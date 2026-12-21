DROP POLICY IF EXISTS "interview sessions update own" ON public.interview_sessions;
REVOKE UPDATE ON public.interview_sessions FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (transcript, updated_at) ON public.interview_sessions FROM authenticated;
REVOKE INSERT (transcript) ON public.interview_sessions FROM authenticated;