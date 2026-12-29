import pg from "pg";

const { Pool } = pg;

const rawDatabaseUrl = (
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_URL_NON_POOLING
)?.trim();

let databaseUrl = rawDatabaseUrl;
const isLocalhost = databaseUrl?.includes("localhost") ?? false;
if (databaseUrl && !isLocalhost) {
  try {
    const parsed = new URL(databaseUrl);
    parsed.searchParams.delete("sslmode");
    databaseUrl = parsed.toString();
  } catch {
    // leave connection string unchanged if URL parsing fails
  }
}

export const pool = new Pool({
  connectionString: databaseUrl,
  ssl: isLocalhost ? false : { rejectUnauthorized: false },
  max: process.env.VERCEL ? 3 : 10,
  idleTimeoutMillis: 30_000,
});
