-- PulseGrid Phase 1 Database Schema (Supabase PostgreSQL)

-- 1. Hospitals Table
CREATE TABLE IF NOT EXISTS hospitals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    corridor text NOT NULL,
    lat float NOT NULL,
    lng float NOT NULL,
    has_ct_scan bool NOT NULL DEFAULT false,
    has_neuro_icu bool NOT NULL DEFAULT false,
    blood_bank_oneg bool NOT NULL DEFAULT false,
    available_ambulances int NOT NULL DEFAULT 0
);

-- 2. Incidents Table
CREATE TABLE IF NOT EXISTS incidents (
    id text PRIMARY KEY,
    status text NOT NULL DEFAULT 'DISPATCHED',
    lat float NOT NULL,
    lng float NOT NULL,
    peak_g_force float NOT NULL,
    pre_crash_kmh float NOT NULL,
    tilt_deg float NOT NULL,
    severity_score int NOT NULL DEFAULT 8,
    assigned_hospital_name text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security with read-only access for anon/authenticated clients
-- (Backend writes using the Service Role key, which bypasses RLS)
ALTER TABLE hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access on hospitals" ON hospitals;
CREATE POLICY "Allow public read access on hospitals"
    ON hospitals FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Allow public read access on incidents" ON incidents;
CREATE POLICY "Allow public read access on incidents"
    ON incidents FOR SELECT
    USING (true);

-- Enable Supabase Realtime for incidents
ALTER PUBLICATION supabase_realtime ADD TABLE incidents;

-- Seed 5 Kolkata / EM Bypass / Beleghata / NH-16 hospitals & clinics
INSERT INTO hospitals (
    name, corridor, lat, lng, has_ct_scan, has_neuro_icu, blood_bank_oneg, available_ambulances
) VALUES
    (
        'Apollo Multispeciality Kolkata',
        'EM Bypass / Beleghata',
        22.5746,
        88.4017,
        true,
        true,
        true,
        4
    ),
    (
        'NRS Medical College & Hospital',
        'Sealdah / AJC Bose Road',
        22.5626,
        88.3627,
        true,
        true,
        true,
        6
    ),
    (
        'AMRI Hospitals Salt Lake',
        'Salt Lake / EM Bypass',
        22.5797,
        88.4143,
        true,
        true,
        true,
        3
    ),
    (
        'Beleghata Trauma & Polyclinic',
        'Beleghata Main Road',
        22.5648,
        88.3932,
        false,
        false,
        false,
        1
    ),
    (
        'NH-16 Dhulagarh Roadside Clinic',
        'NH-16 Corridor',
        22.5812,
        88.1654,
        false,
        false,
        false,
        1
    );
