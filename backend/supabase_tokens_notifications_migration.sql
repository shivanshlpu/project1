-- ==============================================================================
-- AHTRI FFA: Persistent Auth Sessions (Refresh Tokens), FCM Push Tokens & Notifications
-- Safe, idempotent migration (non-destructive, zero data loss).
-- Run once in Supabase SQL Editor.
-- ==============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS logged_out BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.fcm_tokens (
  user_id VARCHAR(64) PRIMARY KEY,
  fcm_token TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
  token VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON public.refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON public.refresh_tokens(expires_at);

CREATE TABLE IF NOT EXISTS public.notifications (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  type VARCHAR(64) DEFAULT 'GENERAL',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data_json JSONB DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);

ALTER TABLE public.fcm_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on fcm_tokens" ON public.fcm_tokens;
CREATE POLICY "Service role full access on fcm_tokens" ON public.fcm_tokens FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on refresh_tokens" ON public.refresh_tokens;
CREATE POLICY "Service role full access on refresh_tokens" ON public.refresh_tokens FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on notifications" ON public.notifications;
CREATE POLICY "Service role full access on notifications" ON public.notifications FOR ALL TO service_role USING (true) WITH CHECK (true);
