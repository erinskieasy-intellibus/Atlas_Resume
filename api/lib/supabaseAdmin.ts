import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./env.js";

export const createSupabaseAdmin = () => {
  const config = getSupabaseConfig();

  return {
    bucket: config.resumeBucket,
    client: createClient(config.url, config.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    })
  };
};
