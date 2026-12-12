-- PulseGrid Phase 2 Database Migration (Supabase PostgreSQL)

-- 1. Enrich incidents table with deterministic kinematics & dispatch metadata
ALTER TABLE incidents
    ADD COLUMN IF NOT EXISTS kinematics_inference text,
    ADD COLUMN IF NOT EXISTS suspected_injuries jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS required_gear jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS victim_count int NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS ambulances_dispatched int NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS bypassed_hospitals jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Create active_helpers table for 2-km Good Samaritan Radar
CREATE TABLE IF NOT EXISTS active_helpers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    lat float NOT NULL,
    lng float NOT NULL,
    status text NOT NULL DEFAULT 'STANDBY',
    assigned_incident_id text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security with public read access for anon/authenticated clients
ALTER TABLE active_helpers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access on active_helpers" ON active_helpers;
CREATE POLICY "Allow public read access on active_helpers"
    ON active_helpers FOR SELECT
    USING (true);

-- Enable Supabase Realtime for active_helpers
ALTER PUBLICATION supabase_realtime ADD TABLE active_helpers;

-- Grant table-level permissions to anon, authenticated, and service_role
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.hospitals, public.incidents, public.active_helpers TO anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.hospitals, public.incidents, public.active_helpers TO service_role;

-- 3. Seed 3 active helpers within 1.5 km of default coordinates (22.5645, 88.3962)
INSERT INTO active_helpers (name, lat, lng, status)
VALUES
    ('Arjun Das (420m away)', 22.5683, 88.3962, 'STANDBY'),
    ('Priya Sen (850m away)', 22.5645, 88.4045, 'STANDBY'),
    ('Rohan Roy (1.4km away)', 22.5535, 88.4030, 'STANDBY');
