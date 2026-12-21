DROP POLICY IF EXISTS "user_stats own" ON public.user_stats;
CREATE POLICY "user_stats select own" ON public.user_stats
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.user_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_stats TO authenticated;
GRANT ALL ON public.user_stats TO service_role;

DROP POLICY IF EXISTS "activity own" ON public.activity_log;
CREATE POLICY "activity select own" ON public.activity_log
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.activity_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.activity_log TO authenticated;
GRANT ALL ON public.activity_log TO service_role;