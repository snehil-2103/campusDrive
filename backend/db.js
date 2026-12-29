import pg from "pg";

const { Pool } = pg;

const databaseUrl = process.env.DATABASE_URL?.trim();

export const pool = new Pool({
  connectionString: databaseUrl,
  ssl: databaseUrl?.includes("localhost")
    ? false
    : { rejectUnauthorized: false },
  max: process.env.VERCEL ? 3 : 10,
  idleTimeoutMillis: 30_000,
});
