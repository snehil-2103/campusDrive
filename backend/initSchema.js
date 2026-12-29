import { pool } from "./db.js";

const SCHEMA_SQL = `
create extension if not exists pgcrypto;

create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references app_users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  mime_type text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create unique index if not exists files_tenant_name_ci_idx
  on files (tenant_id, lower(name));

create table if not exists storage_blobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  sha256 text not null,
  object_path text not null unique,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now(),
  unique (tenant_id, sha256)
);

create table if not exists file_versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references files(id) on delete cascade,
  blob_id uuid not null references storage_blobs(id) on delete restrict,
  version_number integer not null,
  uploaded_by uuid not null references app_users(id),
  created_at timestamptz not null default now(),
  unique (file_id, version_number)
);

create index if not exists file_versions_latest_idx
  on file_versions (file_id, version_number desc);

create table if not exists share_links (
  token text primary key,
  file_id uuid not null references files(id) on delete cascade,
  created_by uuid not null references app_users(id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists share_links_expiry_idx on share_links (expires_at);

create table if not exists activity_logs (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid references app_users(id) on delete set null,
  actor_label text not null,
  action text not null check (
    action in ('upload', 'download', 'share', 'restore', 'delete')
  ),
  file_name text not null,
  occurred_at timestamptz not null default now()
);

create index if not exists activity_tenant_date_idx
  on activity_logs (tenant_id, occurred_at desc);

create table if not exists usage_snapshots (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  used_bytes bigint not null check (used_bytes >= 0),
  recorded_at timestamptz not null default now()
);

create index if not exists usage_tenant_date_idx
  on usage_snapshots (tenant_id, recorded_at desc);
`;

let schemaReady = null;

export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const check = await pool.query(
        "select to_regclass('public.app_users') as ready",
      );
      if (!check.rows[0]?.ready) {
        await pool.query(SCHEMA_SQL);
      }
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
