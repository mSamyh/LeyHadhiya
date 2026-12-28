-- 1. blood_units: remove unauthenticated/public read policy (contains donor_name, reserved_for, bag_number).
-- Public BloodStock page queries blood_stock (aggregate counts), while HospitalPortal queries blood_units as authenticated hospital.
DROP POLICY IF EXISTS "Public can view blood units" ON public.blood_units;

-- 2. hospitals: revoke table-level SELECT from anon and grant column-level SELECT excluding pin_hash.
-- BloodStock (public/guest) selects (id, name, atoll, island).
REVOKE SELECT ON public.hospitals FROM anon;
GRANT SELECT (id, name, address, atoll, island, phone, email, is_active, logo_url, created_at, updated_at) ON public.hospitals TO anon;

-- 3. Reward points: remove direct user INSERT/UPDATE policies on donor_points, points_transactions, redemption_history.
-- Legitimate user point awards/redemptions go through SECURITY DEFINER RPCs (award_donation_points_secure, deduct_donation_points_secure, redeem_reward_secure).
DROP POLICY IF EXISTS "Users can insert their own points" ON public.donor_points;
DROP POLICY IF EXISTS "Users can update their own points" ON public.donor_points;
DROP POLICY IF EXISTS "Users can insert their own transactions" ON public.points_transactions;
DROP POLICY IF EXISTS "Users can insert their own redemptions" ON public.redemption_history;

-- 4. profiles: restrict authenticated SELECT so non-donor user profiles (requesters) are not readable by other signed-in users.
-- Keeps own profile, admin views, and is_donor=true queries (topDonors / donor lookups) working. Guests continue using get_public_donors RPC.
DROP POLICY IF EXISTS "Profiles viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles viewable by owner, admins, or public donors"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT auth.uid()) = id)
    OR public.has_role((SELECT auth.uid()), 'admin'::app_role)
    OR (COALESCE(is_donor, false) = true)
  );

-- 5. donor_directory: restrict authenticated SELECT to admins or unlinked directory donors (hides linked/stale records).
DROP POLICY IF EXISTS "Donor directory viewable by authenticated users" ON public.donor_directory;
CREATE POLICY "Donor directory viewable by authenticated users for unlinked donors"
  ON public.donor_directory
  FOR SELECT
  TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'admin'::app_role)
    OR (linked_profile_id IS NULL)
  );

-- 6. blood_requests: hide soft-deleted and historical (fulfilled/expired) requests from non-owners/non-admins/non-hospitals.
-- Active requests remain visible to authenticated users so donors can respond.
DROP POLICY IF EXISTS "Blood requests viewable by authenticated users" ON public.blood_requests;
CREATE POLICY "Blood requests viewable by authenticated users"
  ON public.blood_requests
  FOR SELECT
  TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'admin'::app_role)
    OR ((SELECT auth.uid()) = requested_by)
    OR (deleted_at IS NULL AND status = 'active')
    OR (
      deleted_at IS NULL
      AND EXISTS (
        SELECT 1 FROM public.hospitals h
        WHERE h.auth_user_id = (SELECT auth.uid())
          AND h.name = blood_requests.hospital_name
      )
    )
  );
