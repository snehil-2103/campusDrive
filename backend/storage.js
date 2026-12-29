import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const missingStorageConfig = [
  !supabaseUrl && "SUPABASE_URL",
  !supabaseServiceRoleKey && "SUPABASE_SERVICE_ROLE_KEY",
].filter(Boolean);

let client = null;

function getClient() {
  if (missingStorageConfig.length) {
    const error = new Error(
      `Missing ${missingStorageConfig.join(" and ")}. Configure Supabase environment variables to enable file storage.`,
    );
    error.status = 503;
    throw error;
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export const storage = {
  get storage() {
    return getClient().storage;
  },
};

export const bucket = process.env.SUPABASE_STORAGE_BUCKET || "campusdrive-files";

export async function deleteStorageObjects(paths) {
  if (!paths.length) return;
  const { error } = await getClient().storage.from(bucket).remove(paths);
  if (error) throw error;
}
