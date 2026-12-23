DROP POLICY IF EXISTS "Anyone can submit companies" ON public.company_submissions;

REVOKE INSERT ON public.company_submissions FROM anon;

CREATE POLICY "Only admins can insert submissions"
ON public.company_submissions
FOR INSERT
TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::app_role)));