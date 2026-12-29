import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  File,
  FileImage,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  LogOut,
  Plus,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "campusdrive-token";
const USER_KEY = "campusdrive-user";
const MAX_QUOTA = 15 * 1024 * 1024;
const activityVerbs = {
  upload: "uploaded",
  download: "downloaded",
  share: "shared",
  restore: "restored",
  delete: "deleted",
};

async function api(endpoint, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.error || `Request failed (${response.status}).`);
    error.details = payload.details;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

function formatBytes(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function fileIcon(mimeType) {
  if (mimeType === "application/pdf") return <FileText size={19} />;
  if (mimeType.startsWith("image/")) return <FileImage size={19} />;
  return <File size={19} />;
}

function readSavedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [values, setValues] = useState({
    name: "",
    email: "",
    password: "",
    tenantName: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api(`/api/auth/${mode === "signup" ? "signup" : "login"}`, {
        method: "POST",
        body: JSON.stringify(values),
      });
      onAuthenticated(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setError("");
  }

  return (
    <main className="auth-layout">
      <section className="auth-story">
        <div className="brand brand-light">
          <span className="brand-mark"><FolderOpen size={22} /></span>
          <span>CampusDrive</span>
        </div>
        <div className="story-copy">
          <span className="eyebrow">YOUR CAMPUS, IN ONE PLACE</span>
          <h1>A safer home for the files your team shares.</h1>
          <p>
            A private, organized file vault for every club, committee, and
            department.
          </p>
          <div className="story-points">
            <span><ShieldCheck size={17} /> Private team spaces</span>
            <span><History size={17} /> Three versions, always</span>
            <span><Clock3 size={17} /> Share links that expire</span>
          </div>
        </div>
        <span className="story-footer">BUILT FOR ABES CLUBS & DEPARTMENTS</span>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <span className="eyebrow">WELCOME TO CAMPUSDRIVE</span>
          <h2>{mode === "signup" ? "Create your space" : "Good to see you"}</h2>
          <p className="muted">
            {mode === "signup"
              ? "Start a team vault. You’ll be its owner."
              : "Sign in to pick up where your team left off."}
          </p>
          <div className="auth-tabs" role="tablist" aria-label="Account access">
            <button
              className={mode === "login" ? "active" : ""}
              onClick={() => changeMode("login")}
              type="button"
            >
              Sign in
            </button>
            <button
              className={mode === "signup" ? "active" : ""}
              onClick={() => changeMode("signup")}
              type="button"
            >
              Create account
            </button>
          </div>
          <form className="form-stack" onSubmit={submit}>
            {mode === "signup" && (
              <>
                <label>
                  Your name
                  <input
                    autoComplete="name"
                    value={values.name}
                    onChange={(event) =>
                      setValues({ ...values, name: event.target.value })
                    }
                    placeholder="Aarav Sharma"
                    required
                  />
                </label>
                <label>
                  Team or department
                  <input
                    value={values.tenantName}
                    onChange={(event) =>
                      setValues({ ...values, tenantName: event.target.value })
                    }
                    placeholder="Robotics Club"
                    required
                  />
                </label>
              </>
            )}
            <label>
              College email
              <input
                autoComplete="email"
                type="email"
                value={values.email}
                onChange={(event) =>
                  setValues({ ...values, email: event.target.value })
                }
                placeholder="you@abes.ac.in"
                required
              />
            </label>
            <label>
              Password
              <input
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                type="password"
                minLength={mode === "signup" ? 8 : undefined}
                value={values.password}
                onChange={(event) =>
                  setValues({ ...values, password: event.target.value })
                }
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                required
              />
            </label>
            {error && <div className="inline-error" role="alert">{error}</div>}
            <button className="button button-primary full-width" disabled={busy}>
              {busy ? "Please wait…" : mode === "signup" ? "Create my vault" : "Sign in"}
              {!busy && <span aria-hidden="true">→</span>}
            </button>
          </form>
          <p className="auth-footnote">
            Private by default <span>·</span> 15 MB per team <span>·</span> Cloud-backed
          </p>
        </div>
      </section>
    </main>
  );
}

function UsageChart({ history, usedBytes, quotaBytes }) {
  const points = useMemo(() => {
    const sorted = [...history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    if (!sorted.length) return [];
    const data = sorted.length === 1 ? [sorted[0], sorted[0]] : sorted;
    return data.map((point, index) => {
      const x = (index / (data.length - 1)) * 300;
      const y = 76 - Math.min(point.usedBytes / quotaBytes, 1) * 66;
      return `${x},${y}`;
    });
  }, [history, quotaBytes]);

  return (
    <div className="chart-wrap" aria-label="Storage use over time">
      <svg viewBox="0 0 300 88" role="img" aria-label="Tenant storage usage trend">
        <defs>
          <linearGradient id="usage-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#6488e8" stopOpacity=".22" />
            <stop offset="100%" stopColor="#6488e8" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 76 H300" stroke="#e8ecf4" strokeDasharray="4 5" />
        {points.length > 0 && (
          <>
            <polygon
              points={`0,86 ${points.join(" ")} 300,86`}
              fill="url(#usage-fill)"
            />
            <polyline
              points={points.join(" ")}
              fill="none"
              stroke="#5577d8"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
      <div className="chart-labels"><span>Last 14 days</span><span>Today · {formatBytes(usedBytes)}</span></div>
    </div>
  );
}

function VersionsDialog({ file, versions, onClose, onRestore, busy }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="versions-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-heading">
          <div>
            <span className="eyebrow">FILE HISTORY</span>
            <h2 id="versions-title">{file.name}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p className="muted">The latest three versions are kept in cloud storage.</p>
        <div className="version-list">
          {versions.map((version, index) => (
            <div className="version-item" key={version.id}>
              <span className={`version-dot ${index === 0 ? "current" : ""}`}>
                {index === 0 ? <Check size={13} /> : `v${version.versionNumber}`}
              </span>
              <div className="version-info">
                <strong>Version {version.versionNumber}{index === 0 ? " · Current" : ""}</strong>
                <span>{formatBytes(version.sizeBytes)} · {formatDate(version.createdAt)} · {version.uploadedBy}</span>
              </div>
              {index > 0 && (
                <button
                  className="button button-quiet button-small"
                  disabled={busy}
                  onClick={() => onRestore(file, version)}
                >
                  <RotateCcw size={14} /> Restore
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(readSavedUser);
  const [tenants, setTenants] = useState([]);
  const [tenantId, setTenantId] = useState("");
  const [files, setFiles] = useState([]);
  const [usage, setUsage] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState(null);

  const activeTenant = tenants.find((tenant) => tenant.id === tenantId);

  const refreshWorkspace = useCallback(async (id) => {
    const [nextFiles, nextUsage, nextActivity] = await Promise.all([
      api(`/api/files?tenantId=${encodeURIComponent(id)}`),
      api(`/api/tenants/${id}/usage`),
      api(`/api/tenants/${id}/activity`),
    ]);
    setFiles(nextFiles);
    setUsage(nextUsage);
    setActivity(nextActivity);
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api("/api/tenants")
      .then((result) => {
        if (cancelled) return;
        setTenants(result);
        setTenantId((selected) =>
          result.some((tenant) => tenant.id === selected)
            ? selected
            : result[0]?.id || "",
        );
      })
      .catch((requestError) => {
        if (cancelled) return;
        setError(requestError.message);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        setToken(null);
        setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !tenantId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    refreshWorkspace(tenantId)
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, tenantId, refreshWorkspace]);

  function authenticated(result) {
    localStorage.setItem(TOKEN_KEY, result.token);
    localStorage.setItem(USER_KEY, JSON.stringify(result.user));
    setToken(result.token);
    setUser(result.user);
    if (result.tenant) {
      setTenants([result.tenant]);
      setTenantId(result.tenant.id);
    }
  }

  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    setTenants([]);
    setTenantId("");
    setFiles([]);
    setUsage(null);
  }

  async function perform(action, successMessage) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await action();
      if (successMessage) setNotice(successMessage);
      if (tenantId) await refreshWorkspace(tenantId);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  async function joinTenant(event) {
    event.preventDefault();
    await perform(async () => {
      const tenant = await api("/api/tenants/join", {
        method: "POST",
        body: JSON.stringify({ inviteCode }),
      });
      const updated = await api("/api/tenants");
      setTenants(updated);
      setTenantId(tenant.id);
      setInviteCode("");
    }, "You joined the team vault.");
  }

  async function uploadFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !tenantId) return;
    await perform(async () => {
      const form = new FormData();
      form.append("tenantId", tenantId);
      form.append("file", file);
      await api("/api/files", { method: "POST", body: form });
    }, "File uploaded to cloud storage.");
  }

  async function downloadFile(file) {
    setError("");
    try {
      const tokenValue = localStorage.getItem(TOKEN_KEY);
      const response = await fetch(`${API_BASE}/api/files/${file.id}/download`, {
        headers: { Authorization: `Bearer ${tokenValue}` },
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || `Download failed (${response.status}).`);
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = file.name;
      link.click();
      URL.revokeObjectURL(objectUrl);
      await refreshWorkspace(tenantId);
    } catch (downloadError) {
      setError(downloadError.message);
    }
  }

  async function shareFile(file) {
    setError("");
    try {
      const result = await api(`/api/files/${file.id}/share`, { method: "POST" });
      await navigator.clipboard.writeText(result.url);
      setNotice("A 10-minute share link was copied to your clipboard.");
      await refreshWorkspace(tenantId);
    } catch (shareError) {
      setError(
        shareError.message.includes("clipboard")
          ? "The link was created, but your browser did not allow clipboard access."
          : shareError.message,
      );
    }
  }

  async function showVersions(file) {
    setError("");
    try {
      const versions = await api(`/api/files/${file.id}/versions`);
      setDialog({ file, versions });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function restoreVersion(file, version) {
    await perform(async () => {
      await api(`/api/files/${file.id}/restore/${version.id}`, { method: "POST" });
      setDialog(null);
    }, `Version ${version.versionNumber} restored as a new version.`);
  }

  async function previewFile(file) {
    setError("");
    try {
      const result = await api(`/api/files/${file.id}/preview`);
      setDialog({ file, previewUrl: result.url });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function deleteFile(file) {
    if (!window.confirm(`Delete "${file.name}" and its stored versions?`)) return;
    await perform(async () => {
      await api(`/api/files/${file.id}`, { method: "DELETE" });
    }, "File and its versions deleted.");
  }

  async function copyInviteCode() {
    try {
      await navigator.clipboard.writeText(activeTenant.invite_code);
      setNotice("Invite code copied.");
    } catch {
      setError("Your browser did not allow clipboard access.");
    }
  }

  const filteredFiles = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    return normalized
      ? files.filter((file) => file.name.toLowerCase().includes(normalized))
      : files;
  }, [files, search]);

  if (!token || !user) return <AuthScreen onAuthenticated={authenticated} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><FolderOpen size={21} /></span>
          <span>CampusDrive</span>
        </div>
        <div className="sidebar-section-label">WORKSPACE</div>
        <label className="tenant-select-wrap">
          <span className="sr-only">Choose a workspace</span>
          <select
            aria-label="Choose a workspace"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
          >
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
        {activeTenant?.role === "owner" && (
          <div className="invite-box">
            <div className="invite-title"><Users size={15} /> Invite your team</div>
            <p>Share this code so members can join.</p>
            <button className="invite-code" onClick={copyInviteCode}>
              <span>{activeTenant.invite_code}</span><Copy size={14} />
            </button>
          </div>
        )}
        <form className="join-form" onSubmit={joinTenant}>
          <label htmlFor="invite-code">Have an invite code?</label>
          <div className="join-input">
            <input
              id="invite-code"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value)}
              placeholder="Enter code"
              required
            />
            <button aria-label="Join team" disabled={busy}><Plus size={16} /></button>
          </div>
        </form>
        <div className="sidebar-bottom">
          <div className="user-chip">
            <span className="avatar">{user.name?.slice(0, 1).toUpperCase()}</span>
            <span className="user-meta"><strong>{user.name}</strong><small>{user.email}</small></span>
          </div>
          <button className="sign-out" onClick={signOut}><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <span className="breadcrumb">Workspace <span>/</span> Files</span>
            <h1>{activeTenant?.name || "Your workspace"}</h1>
          </div>
          <div className="topbar-right">
            <span className="secure-label"><ShieldCheck size={15} /> Private cloud vault</span>
            <label className="button button-primary upload-button">
              <ArrowUpFromLine size={16} /> Upload file
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.docx"
                onChange={uploadFile}
                disabled={busy || !tenantId}
              />
            </label>
          </div>
        </header>

        <div className="page-content">
          {error && (
            <div className="toast toast-error" role="alert">
              <span>{error}</span>
              <button onClick={() => setError("")} aria-label="Dismiss"><X size={16} /></button>
            </div>
          )}
          {notice && (
            <div className="toast toast-success" role="status">
              <Check size={16} /><span>{notice}</span>
              <button onClick={() => setNotice("")} aria-label="Dismiss"><X size={16} /></button>
            </div>
          )}

          <section className="stats-grid">
            <article className="stat-card storage-stat">
              <div className="stat-heading">
                <span>STORAGE USED</span><span className="stat-icon"><HardDrive size={17} /></span>
              </div>
              <div className="stat-number">{formatBytes(usage?.usedBytes || 0)}<small> / 15 MB</small></div>
              <div className="progress-track">
                <span
                  className="progress-fill"
                  style={{ width: `${Math.min(((usage?.usedBytes || 0) / MAX_QUOTA) * 100, 100)}%` }}
                />
              </div>
              <div className="stat-foot">
                <span>{formatBytes(usage?.remainingBytes ?? MAX_QUOTA)} remaining</span>
                <span>{Math.round(((usage?.usedBytes || 0) / MAX_QUOTA) * 100)}%</span>
              </div>
            </article>
            <article className="stat-card">
              <div className="stat-heading">
                <span>FILES IN VAULT</span><span className="stat-icon lavender"><FileText size={17} /></span>
              </div>
              <div className="stat-number">{files.length}<small> files</small></div>
              <div className="stat-foot"><span>Up to 3 versions per file</span><History size={14} /></div>
            </article>
            <article className="stat-card">
              <div className="stat-heading">
                <span>YOUR ROLE</span><span className="stat-icon green"><Users size={17} /></span>
              </div>
              <div className="stat-number role-number">{activeTenant?.role || "member"}</div>
              <div className="stat-foot"><span>In {activeTenant?.name || "this workspace"}</span><ShieldCheck size={14} /></div>
            </article>
          </section>

          <section className="content-grid">
            <article className="panel files-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">YOUR TEAM’S LIBRARY</span>
                  <h2>Files <span className="count-pill">{files.length}</span></h2>
                </div>
                <div className="file-search">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search files…"
                    aria-label="Search files"
                  />
                </div>
              </div>
              <div className="table-head">
                <span>NAME</span><span>SIZE</span><span>UPDATED</span><span>ACTIONS</span>
              </div>
              {loading ? (
                <div className="empty-state"><span className="spinner" /> Loading your files…</div>
              ) : filteredFiles.length ? (
                <div className="file-list">
                  {filteredFiles.map((file) => {
                    const canPreview =
                      file.mimeType === "application/pdf" || file.mimeType.startsWith("image/");
                    return (
                      <div className="file-row" key={file.id}>
                        <div className="file-name-cell">
                          <span className={`file-type-icon ${file.mimeType.startsWith("image/") ? "image" : ""}`}>
                            {fileIcon(file.mimeType)}
                          </span>
                          <span className="file-name-copy">
                            <strong title={file.name}>{file.name}</strong>
                            <small>Version {file.versionNumber} <span>·</span> {file.versionCount} kept</small>
                          </span>
                        </div>
                        <span className="file-size">{formatBytes(file.sizeBytes)}</span>
                        <span className="file-updated">{formatDate(file.updatedAt)}</span>
                        <div className="file-actions">
                          {canPreview && (
                            <button className="icon-button" onClick={() => previewFile(file)} aria-label={`Preview ${file.name}`} title="Preview">
                              <FileImage size={16} />
                            </button>
                          )}
                          <button className="icon-button" onClick={() => downloadFile(file)} aria-label={`Download ${file.name}`} title="Download">
                            <ArrowDownToLine size={16} />
                          </button>
                          <button className="icon-button" onClick={() => shareFile(file)} aria-label={`Share ${file.name}`} title="Create share link">
                            <Share2 size={16} />
                          </button>
                          <button className="icon-button" onClick={() => showVersions(file)} aria-label={`View versions of ${file.name}`} title="Versions">
                            <History size={16} />
                          </button>
                          <button className="icon-button danger-hover" onClick={() => deleteFile(file)} aria-label={`Delete ${file.name}`} title="Delete">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-icon"><FolderOpen size={25} /></span>
                  <strong>{search ? "No matching files" : "Your shared space starts here"}</strong>
                  <span>{search ? "Try a different file name." : "Upload your first PDF, image, or DOCX file."}</span>
                  {!search && (
                    <label className="button button-secondary upload-empty">
                      <ArrowUpFromLine size={15} /> Choose a file
                      <input type="file" accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={uploadFile} disabled={busy} />
                    </label>
                  )}
                </div>
              )}
              <div className="file-panel-footer">
                <span><ShieldCheck size={14} /> Files are private to this workspace</span>
                <span>PDF · PNG · JPG · DOCX</span>
              </div>
            </article>

            <aside className="right-column">
              <article className="panel usage-panel">
                <div className="side-panel-heading">
                  <div><span className="eyebrow">MEASURED SERVICE</span><h2>Usage over time</h2></div>
                  <span className="side-icon"><Activity size={17} /></span>
                </div>
                <UsageChart
                  history={usage?.history || []}
                  usedBytes={usage?.usedBytes || 0}
                  quotaBytes={usage?.quotaBytes || MAX_QUOTA}
                />
                <div className="usage-note"><span className="legend-dot" /> Total storage in use</div>
              </article>
              <article className="panel activity-panel">
                <div className="side-panel-heading">
                  <div><span className="eyebrow">TEAM ACTIVITY</span><h2>Recent activity</h2></div>
                  <span className="side-icon warm"><Clock3 size={17} /></span>
                </div>
                {activity.length ? (
                  <div className="activity-list">
                    {activity.slice(0, 6).map((item, index) => (
                      <div className="activity-item" key={`${item.action}-${item.occurredAt}-${index}`}>
                        <span className={`activity-dot ${item.action}`} />
                        <div>
                          <p><strong>{item.actorName}</strong> {activityVerbs[item.action] || item.action} <b>{item.fileName}</b></p>
                          <time>{formatDate(item.occurredAt)}</time>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="activity-empty">File uploads, shares, and downloads will show up here.</p>
                )}
              </article>
              <div className="tip-card">
                <div className="tip-icon"><Clock3 size={17} /></div>
                <div><strong>Links with a time limit</strong><p>Shared links automatically expire after 10 minutes.</p></div>
              </div>
            </aside>
          </section>
          <footer className="page-footer">
            <span>CampusDrive <i>·</i> A private file vault for campus teams</span>
            <span><ShieldCheck size={14} /> Stored securely in cloud object storage</span>
          </footer>
        </div>
      </main>

      {dialog?.versions && (
        <VersionsDialog
          file={dialog.file}
          versions={dialog.versions}
          onClose={() => setDialog(null)}
          onRestore={restoreVersion}
          busy={busy}
        />
      )}
      {dialog?.previewUrl && (
        <div className="modal-backdrop" onMouseDown={() => setDialog(null)}>
          <section
            className="preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${dialog.file.name}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-heading preview-heading">
              <div><span className="eyebrow">FILE PREVIEW</span><h2>{dialog.file.name}</h2></div>
              <button className="icon-button" onClick={() => setDialog(null)} aria-label="Close"><X size={18} /></button>
            </div>
            {dialog.file.mimeType === "application/pdf" ? (
              <iframe title={`Preview of ${dialog.file.name}`} src={dialog.previewUrl} />
            ) : (
              <img src={dialog.previewUrl} alt={dialog.file.name} />
            )}
          </section>
        </div>
      )}
      {busy && <div className="busy-indicator"><span className="spinner" /> Updating workspace…</div>}
    </div>
  );
}

export default App;
