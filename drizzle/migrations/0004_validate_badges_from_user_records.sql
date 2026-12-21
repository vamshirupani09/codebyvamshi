DROP POLICY IF EXISTS "badges own" ON public.user_badges;
CREATE POLICY "badges select own" ON public.user_badges
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.user_badges FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_badges TO authenticated;
GRANT ALL ON public.user_badges TO service_role;

CREATE OR REPLACE FUNCTION public.sync_my_badges()
RETURNS TABLE (badge_key text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  RETURN QUERY
  WITH activity AS (
    SELECT
      count(*) FILTER (WHERE activity_type = 'code_run') AS code_runs,
      count(*) FILTER (WHERE activity_type = 'ai_query') AS ai_queries,
      count(*) FILTER (WHERE activity_type = 'resume_analysis') AS resume_analyses,
      count(DISTINCT language) FILTER (WHERE language IS NOT NULL) AS languages
    FROM public.activity_log
    WHERE user_id = uid
  ),
  progress AS (
    SELECT count(*) FILTER (WHERE completed) AS topics_done
    FROM public.dsa_progress
    WHERE user_id = uid
  ),
  completions AS (
    SELECT count(*) AS assignments_done
    FROM public.assignment_completions
    WHERE user_id = uid
  ),
  stats AS (
    SELECT
      COALESCE((SELECT xp FROM public.user_stats WHERE user_id = uid), 0) AS xp,
      COALESCE((SELECT coins FROM public.user_stats WHERE user_id = uid), 0) AS coins,
      COALESCE((SELECT longest_streak FROM public.user_stats WHERE user_id = uid), 0) AS longest_streak
  ),
  candidates AS (
    SELECT 'first_run'::text AS badge_key, a.code_runs >= 1 AS earned FROM activity a
    UNION ALL SELECT 'polyglot', a.languages >= 3 FROM activity a
    UNION ALL SELECT 'run_50', a.code_runs >= 50 FROM activity a
    UNION ALL SELECT 'topic_5', p.topics_done >= 5 FROM progress p
    UNION ALL SELECT 'topic_all', p.topics_done >= 12 FROM progress p
    UNION ALL SELECT 'assign_5', c.assignments_done >= 5 FROM completions c
    UNION ALL SELECT 'streak_7', s.longest_streak >= 7 FROM stats s
    UNION ALL SELECT 'streak_30', s.longest_streak >= 30 FROM stats s
    UNION ALL SELECT 'ai_25', a.ai_queries >= 25 FROM activity a
    UNION ALL SELECT 'resume', a.resume_analyses >= 1 FROM activity a
    UNION ALL SELECT 'xp_1000', s.xp >= 1000 FROM stats s
    UNION ALL SELECT 'rich', s.coins >= 500 FROM stats s
  )
  INSERT INTO public.user_badges (user_id, badge_key)
  SELECT uid, candidates.badge_key
  FROM candidates
  WHERE candidates.earned
  ON CONFLICT (user_id, badge_key) DO NOTHING
  RETURNING public.user_badges.badge_key;
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_my_badges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_my_badges() TO authenticated, service_role;