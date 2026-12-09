DROP POLICY IF EXISTS "assignments read all" ON public.assignments;
CREATE POLICY "assignments read all" ON public.assignments FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);