-- Avoid recursive RLS evaluation when a policy checks facility membership.
-- These SECURITY DEFINER helpers only expose the current user's own membership.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_current_user_facility_member(p_facility_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.facility_members AS fm
    WHERE fm.facility_id = p_facility_id
      AND fm.user_id = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_facility_role(p_facility_id UUID)
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT fm.role
  FROM public.facility_members AS fm
  WHERE fm.facility_id = p_facility_id
    AND fm.user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.is_current_user_facility_member(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_user_facility_role(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_current_user_facility_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_facility_role(UUID) TO authenticated;

DROP POLICY IF EXISTS "Members can view their facilities" ON public.facilities;
CREATE POLICY "Members can view their facilities"
  ON public.facilities FOR SELECT TO authenticated
  USING (public.is_current_user_facility_member(id));

DROP POLICY IF EXISTS "Owners and admins can update facilities" ON public.facilities;
CREATE POLICY "Owners and admins can update facilities"
  ON public.facilities FOR UPDATE TO authenticated
  USING (public.current_user_facility_role(id) IN ('owner', 'admin'))
  WITH CHECK (public.current_user_facility_role(id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "Users can view memberships at their facilities" ON public.facility_members;
CREATE POLICY "Users can view memberships at their facilities"
  ON public.facility_members FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.is_current_user_facility_member(facility_id)
  );

COMMIT;
