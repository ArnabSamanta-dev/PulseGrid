import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface Incident {
  id: string;
  status: string;
  lat: number;
  lng: number;
  peak_g_force: number;
  pre_crash_kmh: number;
  tilt_deg: number;
  severity_score: number;
  assigned_hospital_name: string | null;
  kinematics_inference?: string | null;
  suspected_injuries?: string[] | null;
  required_gear?: string[] | null;
  victim_count?: number | null;
  ambulances_dispatched?: number | null;
  bypassed_hospitals?: string[] | null;
  consciousness?: string | null;
  bystander_transcript?: string | null;
  triage_engine_used?: string | null;
  er_checklist?: string[] | null;
  created_at: string;
}

export interface Hospital {
  id: string;
  name: string;
  corridor: string;
  lat: number;
  lng: number;
  has_ct_scan: boolean;
  has_neuro_icu: boolean;
  blood_bank_oneg: boolean;
  available_ambulances: number;
}

export interface ActiveHelper {
  id: string;
  name: string;
  lat: number;
  lng: number;
  status: string;
  assigned_incident_id: string | null;
  updated_at: string;
}

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(url, anonKey);
  }

  return cachedClient;
}
