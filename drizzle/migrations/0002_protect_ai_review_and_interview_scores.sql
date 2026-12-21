DROP POLICY IF EXISTS "github reviews own" ON public.github_repo_reviews;
CREATE POLICY "github reviews select own" ON public.github_repo_reviews
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "github reviews delete own" ON public.github_repo_reviews
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
REVOKE INSERT, UPDATE ON public.github_repo_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.github_repo_reviews TO authenticated;
GRANT ALL ON public.github_repo_reviews TO service_role;

DROP POLICY IF EXISTS "interview sessions own" ON public.interview_sessions;
CREATE POLICY "interview sessions select own" ON public.interview_sessions
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "interview sessions insert own" ON public.interview_sessions
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "interview sessions update own" ON public.interview_sessions
  FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "interview sessions delete own" ON public.interview_sessions
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
REVOKE INSERT, UPDATE ON public.interview_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.interview_sessions TO authenticated;
GRANT INSERT (user_id, interview_type, role_target, company, difficulty, transcript)
  ON public.interview_sessions TO authenticated;
GRANT UPDATE (transcript, updated_at) ON public.interview_sessions TO authenticated;
GRANT ALL ON public.interview_sessions TO service_role;