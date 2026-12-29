-- Optional additive migration to persist device security telemetry across Render restarts.
-- Safe to run multiple times (IF NOT EXISTS). Zero data loss, zero table drops.

ALTER TABLE IF EXISTS public.users
  ADD COLUMN IF NOT EXISTS device_security_status VARCHAR(20) DEFAULT 'VERIFIED',
  ADD COLUMN IF NOT EXISTS device_security_flags JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS device_developer_mode BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS device_adb_enabled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS device_mock_gps BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS device_rooted BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS device_security_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS device_last_camera_error TEXT,
  ADD COLUMN IF NOT EXISTS device_last_camera_error_at TIMESTAMPTZ;
