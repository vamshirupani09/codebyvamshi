DROP POLICY IF EXISTS "resume analyses own" ON public.resume_analyses;
CREATE POLICY "resume analyses select own" ON public.resume_analyses FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "resume analyses delete own" ON public.resume_analyses FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
REVOKE ALL ON TABLE public.resume_analyses FROM PUBLIC, anon;
REVOKE INSERT, UPDATE ON TABLE public.resume_analyses FROM authenticated;
GRANT SELECT, DELETE ON TABLE public.resume_analyses TO authenticated;
GRANT ALL ON TABLE public.resume_analyses TO service_role;