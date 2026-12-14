-- Revoke unintended Data API exposure of internal PostgreSQL trigger helpers.
-- The automatic RLS event trigger stays installed and continues to fire.
-- Both functions are trigger-only; they are not client API endpoints.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
revoke execute on function public.mr_bump_document_revision() from public, anon, authenticated;
