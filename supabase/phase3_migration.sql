-- PulseGrid Phase 3 Database Migration (Supabase PostgreSQL)

-- 1. Add voice triage & AI extraction columns to incidents
ALTER TABLE incidents
    ADD COLUMN IF NOT EXISTS consciousness text DEFAULT 'Evaluating',
    ADD COLUMN IF NOT EXISTS bystander_transcript text,
    ADD COLUMN IF NOT EXISTS triage_engine_used text,
    ADD COLUMN IF NOT EXISTS er_checklist jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Re-assert table-level permissions for Supabase roles
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.hospitals, public.incidents, public.active_helpers TO anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.hospitals, public.incidents, public.active_helpers TO service_role;
