-- Consentiment de salut REACTIVAT (2026-11-30, auditoria de seguretat, troballa 1).
-- Va junt amb CONSENT_ON=true i CONSENT_VERSION=v4-2026-11 a store.js (sw v43).
-- Sense un consentiment de salut vigent, el client no pot desar res (can_write_doc → has_consent).
create or replace function public.consent_required()
 returns boolean language sql immutable set search_path to ''
as $$ select true $$;
