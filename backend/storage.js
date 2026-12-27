import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const missingStorageConfig = [
  !supabaseUrl && "SUPABASE_URL",
  !supabaseServiceRoleKey && "SUPABASE_SERVICE_ROLE_KEY",
].filter(Boolean);

if (missingStorageConfig.length) {
  throw new Error(
    `Missing ${missingStorageConfig.join(" and ")}. Copy .env.example to .env and set your Supabase project URL and service-role key.`,
  );
}

export const storage = createClient(
  supabaseUrl,
  supabaseServiceRoleKey,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export const bucket = process.env.SUPABASE_STORAGE_BUCKET || "campusdrive-files";

export async function deleteStorageObjects(paths) {
  if (!paths.length) return;
  const { error } = await storage.storage.from(bucket).remove(paths);
  if (error) throw error;
}
