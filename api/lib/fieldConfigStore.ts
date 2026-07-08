import {
  DEFAULT_FIELD_CONFIG,
  fieldConfigToStored,
  mergeFieldConfig,
  storedToFieldConfig,
  type ResumeFieldConfig,
  type StoredResumeFieldConfig
} from "../../shared/fieldConfig.js";
import { createSupabaseAdmin } from "./supabaseAdmin.js";

export const getResumeFieldConfig = async (): Promise<ResumeFieldConfig[]> => {
  const { client: supabase } = createSupabaseAdmin();

  const { data, error } = await supabase
    .from("resume_field_config")
    .select("field_key, label, group_name, value_type, enabled, required, review_order, helper_text, updated_at")
    .order("review_order", { ascending: true });

  if (error) {
    if (/relation .*resume_field_config.* does not exist/i.test(error.message)) {
      return DEFAULT_FIELD_CONFIG;
    }

    throw new Error(error.message);
  }

  return mergeFieldConfig(((data ?? []) as StoredResumeFieldConfig[]).map(storedToFieldConfig));
};

export const saveResumeFieldConfig = async (fields: ResumeFieldConfig[]): Promise<ResumeFieldConfig[]> => {
  const { client: supabase } = createSupabaseAdmin();
  const merged = mergeFieldConfig(fields);
  const rows = merged.map(fieldConfigToStored);

  const { data, error } = await supabase
    .from("resume_field_config")
    .upsert(rows, { onConflict: "field_key" })
    .select("field_key, label, group_name, value_type, enabled, required, review_order, helper_text, updated_at")
    .order("review_order", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return mergeFieldConfig(((data ?? []) as StoredResumeFieldConfig[]).map(storedToFieldConfig));
};
