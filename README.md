# CampusDrive

## 1. Project overview

- **Project:** CampusDrive
- **Name:** himanshu saw
- **Roll number:** 
- **Problem chosen:** 3 — CampusDrive
- **Summary (15 words or fewer):** A private, versioned cloud file vault for campus clubs and departments.

## 2. System parameters

Set in [`backend/config.js`](./backend/config.js):

| Parameter | Value |
| --- | --- |
| Quota per tenant | 15 MiB (15 × 1024 × 1024 bytes) |
| Share-link expiry | 10 minutes |
| Versions kept | 3; older versions are removed automatically |
| Allowed files | PDF, PNG, JPG/JPEG, DOCX |

The tenant quota counts each unique content hash once. Identical content in a tenant reuses its private object, and removing the last reference frees the quota.

## 3. Technical architecture

![CampusDrive architecture](./docs/architecture.png)

| Layer | Service | Service model | Why |
| --- | --- | --- | --- |
| Frontend | React + Vite on Vercel | PaaS | Managed static build and global delivery |
| Backend | Node.js + Express on Render | PaaS | Stateless REST API; can scale across instances |
| Database | Supabase Postgres | DBaaS / PaaS | Durable tenant, version, audit, and quota metadata |
| Object storage | Supabase Storage, private bucket | Storage PaaS | Durable cloud objects; no app-server disk |
| Overall application | CampusDrive | SaaS | Multiple campus teams share one hosted service with isolated workspaces |
| Underlying compute/network | Cloud provider infrastructure | IaaS | Provider-managed virtualized compute, network, and storage |

The API verifies a signed session and the user's tenant membership before every tenant/file operation. Database rows and storage paths carry tenant ownership. The API holds no file data on local disk; uploads are buffered for processing and sent directly to the private Supabase bucket.

## 4. Proof of zero cost

Expected free-tier services: Vercel Hobby (frontend), Render Free (API), Supabase Free (Postgres and Storage), and GitHub (source control). **Before submission, confirm truthfully that no credit/debit card was entered and no paid plan was started.** This project does not provision any cloud service automatically; check current plan limits and never enable a paid or pay-as-you-go service.

## 5. Scaling to 800 users

The React frontend is statically served and can use a CDN. At a simultaneous 800-user burst, the first constraints are likely to be the free API's instance/concurrency limits, Postgres connection capacity, and storage bandwidth; a cold Render instance can also add wake-up delay. Keep API instances stateless, use the Postgres pool, and scale horizontally or use serverless/scale-to-zero compute when available. Increase database connection capacity carefully (or use a pooler), monitor object-storage egress, and rate-limit or queue unusually large bursts. Tenant row locks serialize quota-changing writes for correctness, so heavy concurrent uploads to one tenant may wait; uploads across tenants can proceed independently. Free-tier limits are not a production capacity guarantee.

## 6. Setup and API

### Local setup

1. Install Node.js 20 or newer and npm.
2. Create a Supabase project, then create a **private** Storage bucket named `campusdrive-files`.
3. Run [`database/schema.sql`](./database/schema.sql) in the Supabase SQL Editor.
4. Copy `.env.example` to `.env` and fill in the values below. Keep `.env` out of Git.
5. Install and start:

   ```powershell
   npm install
   npm run dev
   ```

   The frontend runs at `http://localhost:5173`; the API runs at `http://localhost:4000`.

| Variable | Purpose |
| --- | --- |
| `PORT` | API port |
| `JWT_SECRET` | Random secret, at least 32 characters |
| `ROLL_NO` | Your university roll number for `/health` |
| `COMMIT_SHA` | Optional commit override; Render's Git commit value is used when available |
| `DATABASE_URL` | Supabase Postgres connection string |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key; never expose to the frontend |
| `SUPABASE_STORAGE_BUCKET` | Private object bucket (default: `campusdrive-files`) |
| `PUBLIC_API_URL` | Public API origin used in share links |
| `FRONTEND_URL` | Frontend origin allowed by API CORS |
| `VITE_API_URL` | Optional frontend API origin; leave unset for local Vite proxy |

### REST endpoints

Protected endpoints require `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Deployment health, roll number, problem, and commit |
| `POST` | `/api/auth/signup` | Create an account and owner tenant |
| `POST` | `/api/auth/login` | Sign in |
| `GET` | `/api/tenants` | List the signed-in user's tenants |
| `POST` | `/api/tenants/join` | Join with `{ "inviteCode": "..." }` |
| `GET` | `/api/tenants/{id}/usage` | Used, remaining, quota, and 14-day history |
| `GET` | `/api/tenants/{id}/activity` | Tenant activity log |
| `POST` | `/api/files` | Multipart upload (`tenantId`, `file`) |
| `GET` | `/api/files?tenantId={id}` | List tenant files |
| `GET` | `/api/files/{id}/versions` | List the retained versions |
| `POST` | `/api/files/{id}/restore/{versionId}` | Restore a version as a new latest version |
| `GET` | `/api/files/{id}/preview` | Get a short-lived preview URL for PDF/images |
| `GET` | `/api/files/{id}/download` | Download the latest version |
| `POST` | `/api/files/{id}/share` | Create a 10-minute share link |
| `GET` | `/s/{token}` | Public download; expired links return HTTP 410 |
| `DELETE` | `/api/files/{id}` | Delete a file and its retained versions |

### Deployment

Deploy the frontend from the `frontend` workspace to Vercel with `VITE_API_URL` set to the API origin. Deploy the API from the repository root to Render using `npm start`; set the server environment variables from `.env.example`, plus the production `FRONTEND_URL`, `PUBLIC_API_URL`, and `ROLL_NO`. Create the private Supabase bucket and run the SQL schema before evaluating the API. `/health` reports the configured roll number and commit hash.

## 7. Important links

- **Live demo:** Add your deployed frontend URL
- **Backend health:** Add your deployed API `/health` URL
- **GitHub repository:** Add your public repository URL
- **Demo video (2–3 minutes):** Add your unlisted video URL
- **Architecture diagram:** [`docs/architecture.png`](./docs/architecture.png) (editable vector source: [`docs/architecture.svg`](./docs/architecture.svg))

## 8. Declaration

Replace this section with your own declaration before submission. This starter was prepared with GitHub Copilot (AI assistance); review, understand, and declare the tools used in your final submission.
