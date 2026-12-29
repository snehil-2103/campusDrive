import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { pool } from "./db.js";
import { bucket, deleteStorageObjects, storage } from "./storage.js";

const app = express();
const port = Number(process.env.PORT || 4000);
const jwtSecret = process.env.JWT_SECRET;
const maxUploadBytes = config.tenantQuotaBytes;

if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must contain at least 32 characters.");
}

const externalUrl = (process.env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "");
const frontendOrigin = (
  process.env.FRONTEND_URL ||
  externalUrl ||
  "http://localhost:5173"
).replace(/\/$/, "");

app.use(
  cors({
    origin: frontendOrigin,
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
});

function signToken(user) {
  return jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: "7d" });
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

async function authenticate(req, res, next) {
  const authorization = req.get("authorization");
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : null;
  if (!token) return next(new HttpError(401, "Sign in to continue."));

  let claims;
  try {
    claims = jwt.verify(token, jwtSecret);
  } catch {
    return next(new HttpError(401, "Your session has expired. Please sign in again."));
  }

  try {
    const result = await pool.query(
      "select id, name, email from app_users where id = $1",
      [claims.sub],
    );
    if (!result.rowCount) {
      return next(new HttpError(401, "Your account could not be found."));
    }
    req.user = result.rows[0];
    return next();
  } catch (error) {
    return next(error);
  }
}

async function requireTenantMember(tenantId, userId) {
  const result = await pool.query(
    `select t.id, t.name, t.invite_code, m.role
       from tenants t
       join memberships m on m.tenant_id = t.id
      where t.id = $1 and m.user_id = $2`,
    [tenantId, userId],
  );
  if (!result.rowCount) throw new HttpError(404, "Tenant not found.");
  return result.rows[0];
}

async function requireFileMember(fileId, userId) {
  const result = await pool.query(
    `select f.id, f.tenant_id, f.name, f.mime_type
       from files f
       join memberships m on m.tenant_id = f.tenant_id
      where f.id = $1 and m.user_id = $2`,
    [fileId, userId],
  );
  if (!result.rowCount) throw new HttpError(404, "File not found.");
  return result.rows[0];
}

function safeFileName(name) {
  return `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function validateUploadedFile(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  const allowed = config.allowedFileTypes[extension];
  if (!allowed || file.mimetype !== allowed.mimeType) {
    throw new HttpError(415, "Only PDF, PNG, JPG, and DOCX files are allowed.");
  }

  const expected =
    extension === ".pdf"
      ? Buffer.from(allowed.signature)
      : Buffer.from(allowed.signature, "hex");
  const signature =
    extension === ".pdf"
      ? Buffer.from(file.buffer.subarray(0, expected.length)).toString()
      : file.buffer.subarray(0, expected.length);
  const matches =
    extension === ".pdf"
      ? signature === allowed.signature
      : signature.equals(expected);
  if (!matches) {
    throw new HttpError(415, "The file contents do not match the selected file type.");
  }
  return { extension, mimeType: allowed.mimeType };
}

function logCleanupFailure(error, description) {
  console.error(`${description}:`, error);
}

async function storeVersion({
  tenantId,
  user,
  fileId,
  name,
  mimeType,
  buffer,
  action = "upload",
}) {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const client = await pool.connect();
  let uploadedPath;
  let pathsToDelete = [];

  try {
    await client.query("begin");
    const tenant = await client.query(
      "select id from tenants where id = $1 for update",
      [tenantId],
    );
    if (!tenant.rowCount) throw new HttpError(404, "Tenant not found.");

    let file;
    if (fileId) {
      const result = await client.query(
        "select id, name, mime_type from files where id = $1 and tenant_id = $2 for update",
        [fileId, tenantId],
      );
      if (!result.rowCount) throw new HttpError(404, "File not found.");
      file = result.rows[0];
    } else {
      const existing = await client.query(
        `select id, name, mime_type from files
          where tenant_id = $1 and lower(name) = lower($2)
          for update`,
        [tenantId, name],
      );
      if (existing.rowCount) {
        file = existing.rows[0];
      } else {
        const created = await client.query(
          `insert into files (tenant_id, name, mime_type)
           values ($1, $2, $3) returning id, name, mime_type`,
          [tenantId, name, mimeType],
        );
        file = created.rows[0];
      }
    }

    const existingBlob = await client.query(
      "select id from storage_blobs where tenant_id = $1 and sha256 = $2",
      [tenantId, sha256],
    );
    let blobId;

    if (existingBlob.rowCount) {
      blobId = existingBlob.rows[0].id;
    } else {
      const usage = await client.query(
        "select coalesce(sum(size_bytes), 0)::bigint as used_bytes from storage_blobs where tenant_id = $1",
        [tenantId],
      );
      const usedBytes = Number(usage.rows[0].used_bytes);
      if (usedBytes + buffer.length > config.tenantQuotaBytes) {
        throw new HttpError(413, "Tenant storage quota exceeded.", {
          usedBytes,
          incomingBytes: buffer.length,
          quotaBytes: config.tenantQuotaBytes,
          remainingBytes: Math.max(0, config.tenantQuotaBytes - usedBytes),
        });
      }

      uploadedPath = `${tenantId}/${sha256.slice(0, 2)}/${sha256}`;
      const { error } = await storage.storage
        .from(bucket)
        .upload(uploadedPath, buffer, { contentType: mimeType, upsert: false });
      if (error) throw new HttpError(503, `Object storage upload failed: ${error.message}`);

      const insertedBlob = await client.query(
        `insert into storage_blobs (tenant_id, sha256, object_path, size_bytes)
         values ($1, $2, $3, $4) returning id`,
        [tenantId, sha256, uploadedPath, buffer.length],
      );
      blobId = insertedBlob.rows[0].id;
    }

    const version = await client.query(
      "select coalesce(max(version_number), 0) + 1 as next_version from file_versions where file_id = $1",
      [file.id],
    );
    await client.query(
      `insert into file_versions (file_id, blob_id, version_number, uploaded_by)
       values ($1, $2, $3, $4)`,
      [file.id, blobId, version.rows[0].next_version, user.id],
    );

    await client.query(
      `delete from file_versions
        where file_id = $1
          and id in (
            select id from file_versions
             where file_id = $1
             order by version_number desc
             offset $2
          )`,
      [file.id, config.versionsKept],
    );
    const removed = await client.query(
      `delete from storage_blobs b
        where b.tenant_id = $1
          and not exists (select 1 from file_versions v where v.blob_id = b.id)
        returning object_path`,
      [tenantId],
    );
    pathsToDelete = removed.rows.map((row) => row.object_path);

    await client.query(
      `insert into activity_logs (tenant_id, user_id, actor_label, action, file_name)
       values ($1, $2, $3, $4, $5)`,
      [tenantId, user.id, user.name, action, file.name],
    );
    const newUsage = await client.query(
      "select coalesce(sum(size_bytes), 0)::bigint as used_bytes from storage_blobs where tenant_id = $1",
      [tenantId],
    );
    await client.query(
      "insert into usage_snapshots (tenant_id, used_bytes) values ($1, $2)",
      [tenantId, newUsage.rows[0].used_bytes],
    );
    await client.query("commit");

    try {
      await deleteStorageObjects(pathsToDelete);
    } catch (error) {
      logCleanupFailure(error, "Unable to remove unreferenced storage objects");
    }

    return {
      id: file.id,
      name: file.name,
      mimeType: file.mime_type,
      version: Number(version.rows[0].next_version),
      sizeBytes: buffer.length,
    };
  } catch (error) {
    await client.query("rollback");
    if (uploadedPath) {
      try {
        await deleteStorageObjects([uploadedPath]);
      } catch (cleanupError) {
        logCleanupFailure(cleanupError, "Unable to clean up a failed upload");
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

app.get("/health", (_req, res) => {
  const commit =
    process.env.COMMIT_SHA ||
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "local";
  res.json({
    roll_no: process.env.ROLL_NO || "YOUR_ROLL_NUMBER",
    problem: 3,
    commit: commit.slice(0, 7),
  });
});

app.post(
  "/api/auth/signup",
  asyncRoute(async (req, res) => {
    const { name, email, password, tenantName } = req.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 8 ||
      typeof tenantName !== "string" ||
      !tenantName.trim()
    ) {
      throw new HttpError(
        400,
        "Enter your name, a valid email, a tenant name, and a password of at least 8 characters.",
      );
    }

    const client = await pool.connect();
    let user;
    let tenant;
    try {
      await client.query("begin");
      const createdUser = await client.query(
        `insert into app_users (name, email, password_hash)
         values ($1, $2, $3) returning id, name, email`,
        [
          name.trim().slice(0, 100),
          email.trim().toLowerCase(),
          await bcrypt.hash(password, 12),
        ],
      );
      user = createdUser.rows[0];
      const createdTenant = await client.query(
        `insert into tenants (name, invite_code) values ($1, $2)
         returning id, name, invite_code`,
        [
          tenantName.trim().slice(0, 100),
          crypto.randomBytes(8).toString("hex").toUpperCase(),
        ],
      );
      tenant = createdTenant.rows[0];
      await client.query(
        "insert into memberships (tenant_id, user_id, role) values ($1, $2, 'owner')",
        [tenant.id, user.id],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      if (error.code === "23505") {
        throw new HttpError(409, "An account with this email already exists.");
      }
      throw error;
    } finally {
      client.release();
    }

    res.status(201).json({
      token: signToken(user),
      user,
      tenant: { ...tenant, role: "owner" },
    });
  }),
);

app.post(
  "/api/auth/login",
  asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string") {
      throw new HttpError(400, "Enter your email and password.");
    }
    const result = await pool.query(
      "select id, name, email, password_hash from app_users where email = $1",
      [email.trim().toLowerCase()],
    );
    if (
      !result.rowCount ||
      !(await bcrypt.compare(password, result.rows[0].password_hash))
    ) {
      throw new HttpError(401, "Email or password is incorrect.");
    }
    const { password_hash: _passwordHash, ...user } = result.rows[0];
    res.json({ token: signToken(user), user });
  }),
);

app.get(
  "/api/tenants",
  authenticate,
  asyncRoute(async (req, res) => {
    const result = await pool.query(
      `select t.id, t.name, t.invite_code, m.role
         from tenants t
         join memberships m on m.tenant_id = t.id
        where m.user_id = $1
        order by t.created_at`,
      [req.user.id],
    );
    res.json(
      result.rows.map((tenant) => ({
        ...tenant,
        invite_code: tenant.role === "owner" ? tenant.invite_code : null,
      })),
    );
  }),
);

app.post(
  "/api/tenants/join",
  authenticate,
  asyncRoute(async (req, res) => {
    const inviteCode = req.body?.inviteCode;
    if (typeof inviteCode !== "string" || !inviteCode.trim()) {
      throw new HttpError(400, "Enter an invite code.");
    }
    const result = await pool.query(
      "select id, name from tenants where invite_code = $1",
      [inviteCode.trim().toUpperCase()],
    );
    if (!result.rowCount) throw new HttpError(404, "Invite code not found.");
    const tenant = result.rows[0];
    await pool.query(
      `insert into memberships (tenant_id, user_id, role)
       values ($1, $2, 'member') on conflict (tenant_id, user_id) do nothing`,
      [tenant.id, req.user.id],
    );
    res.status(201).json({ ...tenant, role: "member" });
  }),
);

app.get(
  "/api/tenants/:id/usage",
  authenticate,
  asyncRoute(async (req, res) => {
    await requireTenantMember(req.params.id, req.user.id);
    const usage = await pool.query(
      "select coalesce(sum(size_bytes), 0)::bigint as used_bytes from storage_blobs where tenant_id = $1",
      [req.params.id],
    );
    const usedBytes = Number(usage.rows[0].used_bytes);
    await pool.query(
      "insert into usage_snapshots (tenant_id, used_bytes) values ($1, $2)",
      [req.params.id, usedBytes],
    );
    const history = await pool.query(
      `select distinct on (date_trunc('day', recorded_at))
              date_trunc('day', recorded_at)::date as date, used_bytes
         from usage_snapshots
        where tenant_id = $1 and recorded_at >= now() - interval '13 days'
        order by date_trunc('day', recorded_at), recorded_at desc`,
      [req.params.id],
    );
    res.json({
      usedBytes,
      quotaBytes: config.tenantQuotaBytes,
      remainingBytes: Math.max(0, config.tenantQuotaBytes - usedBytes),
      history: history.rows.map((row) => ({
        date: row.date,
        usedBytes: Number(row.used_bytes),
      })),
    });
  }),
);

app.get(
  "/api/tenants/:id/activity",
  authenticate,
  asyncRoute(async (req, res) => {
    await requireTenantMember(req.params.id, req.user.id);
    const result = await pool.query(
      `select action, file_name as "fileName", actor_label as "actorName",
              occurred_at as "occurredAt"
         from activity_logs
        where tenant_id = $1
        order by occurred_at desc
        limit 100`,
      [req.params.id],
    );
    res.json(result.rows);
  }),
);

app.get(
  "/api/files",
  authenticate,
  asyncRoute(async (req, res) => {
    const tenantId = req.query.tenantId;
    if (typeof tenantId !== "string") {
      throw new HttpError(400, "A tenantId is required.");
    }
    await requireTenantMember(tenantId, req.user.id);
    const result = await pool.query(
      `select f.id, f.name, f.mime_type as "mimeType", f.created_at as "createdAt",
              latest.version_number as "versionNumber",
              latest.created_at as "updatedAt",
              b.size_bytes as "sizeBytes",
              (select count(*)::integer from file_versions all_versions
                where all_versions.file_id = f.id) as "versionCount"
         from files f
         join lateral (
           select v.blob_id, v.version_number, v.created_at
             from file_versions v
            where v.file_id = f.id
            order by v.version_number desc
            limit 1
         ) latest on true
         join storage_blobs b on b.id = latest.blob_id
        where f.tenant_id = $1
        order by latest.created_at desc`,
      [tenantId],
    );
    res.json(
      result.rows.map((row) => ({
        ...row,
        sizeBytes: Number(row.sizeBytes),
        versionNumber: Number(row.versionNumber),
      })),
    );
  }),
);

app.get(
  "/api/files/:id/versions",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const result = await pool.query(
      `select v.id, v.version_number as "versionNumber",
              v.created_at as "createdAt", b.size_bytes as "sizeBytes",
              u.name as "uploadedBy"
         from file_versions v
         join storage_blobs b on b.id = v.blob_id
         join app_users u on u.id = v.uploaded_by
        where v.file_id = $1
        order by v.version_number desc`,
      [file.id],
    );
    res.json(
      result.rows.map((version) => ({
        ...version,
        versionNumber: Number(version.versionNumber),
        sizeBytes: Number(version.sizeBytes),
      })),
    );
  }),
);

app.post(
  "/api/files",
  authenticate,
  upload.single("file"),
  asyncRoute(async (req, res) => {
    const tenantId = req.body?.tenantId;
    if (typeof tenantId !== "string") {
      throw new HttpError(400, "A tenantId is required.");
    }
    await requireTenantMember(tenantId, req.user.id);
    if (!req.file) throw new HttpError(400, "Choose a file to upload.");
    const { mimeType } = validateUploadedFile(req.file);
    const name = path
      .basename(req.file.originalname)
      .replace(/[\r\n]/g, "")
      .trim()
      .slice(0, 255);
    if (!name) throw new HttpError(400, "The file name is empty.");
    const result = await storeVersion({
      tenantId,
      user: req.user,
      name,
      mimeType,
      buffer: req.file.buffer,
    });
    res.status(201).json(result);
  }),
);

app.post(
  "/api/files/:id/restore/:versionId",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const result = await pool.query(
      `select b.object_path
         from file_versions v
         join storage_blobs b on b.id = v.blob_id
        where v.id = $1 and v.file_id = $2`,
      [req.params.versionId, file.id],
    );
    if (!result.rowCount) throw new HttpError(404, "Version not found.");
    const { data, error } = await storage.storage
      .from(bucket)
      .download(result.rows[0].object_path);
    if (error) throw new HttpError(503, `Object storage download failed: ${error.message}`);
    const restored = await storeVersion({
      tenantId: file.tenant_id,
      user: req.user,
      fileId: file.id,
      name: file.name,
      mimeType: file.mime_type,
      buffer: Buffer.from(await data.arrayBuffer()),
      action: "restore",
    });
    res.status(201).json(restored);
  }),
);

app.get(
  "/api/files/:id/preview",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const result = await pool.query(
      `select b.object_path from file_versions v
         join storage_blobs b on b.id = v.blob_id
        where v.file_id = $1 order by v.version_number desc limit 1`,
      [file.id],
    );
    const { data, error } = await storage.storage
      .from(bucket)
      .createSignedUrl(result.rows[0].object_path, 60);
    if (error) throw new HttpError(503, `Object storage preview failed: ${error.message}`);
    res.json({ url: data.signedUrl, mimeType: file.mime_type });
  }),
);

app.get(
  "/api/files/:id/download",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const result = await pool.query(
      `select b.object_path from file_versions v
         join storage_blobs b on b.id = v.blob_id
        where v.file_id = $1 order by v.version_number desc limit 1`,
      [file.id],
    );
    const { data, error } = await storage.storage
      .from(bucket)
      .download(result.rows[0].object_path);
    if (error) throw new HttpError(503, `Object storage download failed: ${error.message}`);
    await pool.query(
      `insert into activity_logs (tenant_id, user_id, actor_label, action, file_name)
       values ($1, $2, $3, 'download', $4)`,
      [file.tenant_id, req.user.id, req.user.name, file.name],
    );
    res.set({
      "Content-Type": file.mime_type,
      "Content-Disposition": safeFileName(file.name),
      "Cache-Control": "private, no-store",
    });
    res.send(Buffer.from(await data.arrayBuffer()));
  }),
);

app.post(
  "/api/files/:id/share",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const token = crypto.randomBytes(32).toString("base64url");
    const result = await pool.query(
      `insert into share_links (token, file_id, created_by, expires_at)
       values ($1, $2, $3, now() + ($4 * interval '1 minute'))
       returning expires_at`,
      [token, file.id, req.user.id, config.shareExpiryMinutes],
    );
    await pool.query(
      `insert into activity_logs (tenant_id, user_id, actor_label, action, file_name)
       values ($1, $2, $3, 'share', $4)`,
      [file.tenant_id, req.user.id, req.user.name, file.name],
    );
    const apiUrl = (
      process.env.PUBLIC_API_URL ||
      externalUrl ||
      `http://localhost:${port}`
    ).replace(/\/$/, "");
    res.status(201).json({
      url: `${apiUrl}/s/${token}`,
      expiresAt: result.rows[0].expires_at,
    });
  }),
);

app.delete(
  "/api/files/:id",
  authenticate,
  asyncRoute(async (req, res) => {
    const file = await requireFileMember(req.params.id, req.user.id);
    const client = await pool.connect();
    let pathsToDelete = [];
    try {
      await client.query("begin");
      await client.query("select id from tenants where id = $1 for update", [
        file.tenant_id,
      ]);
      const removedFile = await client.query(
        "delete from files where id = $1 and tenant_id = $2 returning name",
        [file.id, file.tenant_id],
      );
      if (!removedFile.rowCount) throw new HttpError(404, "File not found.");
      const unused = await client.query(
        `delete from storage_blobs b
          where b.tenant_id = $1
            and not exists (select 1 from file_versions v where v.blob_id = b.id)
          returning object_path`,
        [file.tenant_id],
      );
      pathsToDelete = unused.rows.map((row) => row.object_path);
      await client.query(
        `delete from share_links where file_id = $1`,
        [file.id],
      );
      await client.query(
        `insert into activity_logs (tenant_id, user_id, actor_label, action, file_name)
         values ($1, $2, $3, 'delete', $4)`,
        [file.tenant_id, req.user.id, req.user.name, file.name],
      );
      const usage = await client.query(
        "select coalesce(sum(size_bytes), 0)::bigint as used_bytes from storage_blobs where tenant_id = $1",
        [file.tenant_id],
      );
      await client.query(
        "insert into usage_snapshots (tenant_id, used_bytes) values ($1, $2)",
        [file.tenant_id, usage.rows[0].used_bytes],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
    try {
      await deleteStorageObjects(pathsToDelete);
    } catch (error) {
      logCleanupFailure(error, "Unable to remove deleted file objects");
    }
    res.status(204).end();
  }),
);

app.get(
  "/s/:token",
  asyncRoute(async (req, res) => {
    const result = await pool.query(
      `select sl.expires_at, f.id as file_id, f.tenant_id, f.name, f.mime_type
         from share_links sl
         join files f on f.id = sl.file_id
        where sl.token = $1`,
      [req.params.token],
    );
    if (!result.rowCount) throw new HttpError(404, "This share link is invalid.");
    const share = result.rows[0];
    if (new Date(share.expires_at).getTime() <= Date.now()) {
      throw new HttpError(410, "This share link has expired.");
    }
    const latest = await pool.query(
      `select b.object_path from file_versions v
         join storage_blobs b on b.id = v.blob_id
        where v.file_id = $1 order by v.version_number desc limit 1`,
      [share.file_id],
    );
    if (!latest.rowCount) throw new HttpError(404, "The shared file is no longer available.");
    const { data, error } = await storage.storage
      .from(bucket)
      .download(latest.rows[0].object_path);
    if (error) throw new HttpError(503, `Object storage download failed: ${error.message}`);
    await pool.query(
      `insert into activity_logs (tenant_id, actor_label, action, file_name)
       values ($1, 'Shared-link visitor', 'download', $2)`,
      [share.tenant_id, share.name],
    );
    res.set({
      "Content-Type": share.mime_type,
      "Content-Disposition": safeFileName(share.name),
      "Cache-Control": "private, no-store",
    });
    res.send(Buffer.from(await data.arrayBuffer()));
  }),
);

const frontendDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "frontend",
  "dist",
);
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (
      req.method === "GET" &&
      !req.path.startsWith("/api/") &&
      !req.path.startsWith("/s/") &&
      req.path !== "/health"
    ) {
      return res.sendFile(path.join(frontendDist, "index.html"));
    }
    return next();
  });
}

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? `File exceeds the maximum upload size of ${maxUploadBytes} bytes.`
        : error.message;
    return res.status(413).json({ error: message });
  }
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({
    error: status === 500 ? "An unexpected server error occurred." : error.message,
    ...(error.details ? { details: error.details } : {}),
  });
});

app.listen(port, () => {
  console.log(`CampusDrive API listening on port ${port}`);
});
