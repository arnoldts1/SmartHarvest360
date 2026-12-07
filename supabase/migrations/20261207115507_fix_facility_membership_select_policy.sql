BEGIN;

DROP POLICY IF EXISTS "Users can view membership at their facilities"
  ON public.facility_members;
DROP POLICY IF EXISTS "Users can view memberships at their facilities"
  ON public.facility_members;

CREATE POLICY "Users can view membership at their facilities"
  ON public.facility_members
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

COMMIT;
