-- Lets the gac-send-push edge function (service_role) read members' push preferences.
-- Without this, "Save & compose push" / "Publish & compose push" sends failed with
-- "permission denied for table gac_profiles" on the live project.
-- Applied to live (GAC Website) 2026-12-13; the sandbox already has full table grants.
grant select (push_announcements_enabled, push_messages_enabled) on table public.gac_profiles to service_role;
