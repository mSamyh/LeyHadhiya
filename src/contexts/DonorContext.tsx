import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Session } from "@supabase/supabase-js";

export interface Profile {
  id: string;
  full_name: string;
  avatar_url: string | null;
  blood_group?: string | null;
  availability_status?: string | null;
  is_donor?: boolean;
  is_founder?: boolean;
  phone?: string | null;
  atoll?: string | null;
  island?: string | null;
  district?: string | null;
  last_donation_date?: string | null;
}

interface DonorContextType {
  profile: Profile | null;
  topDonors: any[];
  isLoggedIn: boolean;
  /** Current auth session, owned by this provider so it survives route changes. */
  session: Session | null;
  /** False only until the very first session check resolves (skipped when a cached session exists). */
  authReady: boolean;
  isAdmin: boolean;
  isHospital: boolean;
  isMerchant: boolean;
  totalPoints: number;
  refreshProfile: () => void;
  refreshTopDonors: () => void;
}


/**
 * Synchronously read the persisted Supabase session from localStorage so the
 * first render already knows whether the user is signed in. Without this,
 * every mount starts as "logged out" until the async getSession() resolves.
 */
function readCachedSession(): Session | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !/^sb-.+-auth-token$/.test(key)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      let parsed: any;
      try {
        parsed = JSON.parse(raw);
      } catch {
        try {
          parsed = JSON.parse(atob(raw.replace(/^base64-/, "")));
        } catch {
          continue;
        }
      }
      const candidate = parsed?.currentSession ?? parsed;
      if (candidate && typeof candidate.access_token === "string" && candidate.user) {
        return candidate as Session;
      }
    }
  } catch {
    // storage blocked
  }
  return null;
}

const DonorContext = createContext<DonorContextType | undefined>(undefined);

export const DonorProvider = ({ children }: { children: ReactNode }) => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [topDonors, setTopDonors] = useState<any[]>([]);
  const [session, setSession] = useState<Session | null>(() => readCachedSession());
  const [authReady, setAuthReady] = useState<boolean>(() => readCachedSession() !== null);
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => readCachedSession() !== null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isHospital, setIsHospital] = useState(false);
  const [isMerchant, setIsMerchant] = useState(false);
  const [totalPoints, setTotalPoints] = useState(0);

  useEffect(() => {
    let mounted = true;

    // Subscribe BEFORE reading the session so no auth event is missed.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!mounted) return;
        if (nextSession?.user) {
          setSession(nextSession);
          setIsLoggedIn(true);
          setAuthReady(true);
          if (event !== "TOKEN_REFRESHED") fetchUserBundle(nextSession.user.id);
        } else if (event === "SIGNED_OUT") {
          setSession(null);
          setIsLoggedIn(false);
          setAuthReady(true);
          setProfile(null);
          setIsAdmin(false);
          setIsHospital(false);
          setIsMerchant(false);
          setTotalPoints(0);
        }
      }
    );

    supabase.auth.getSession().then(({ data: { session: current } }) => {
      if (!mounted) return;
      if (current?.user) {
        setSession(current);
        setIsLoggedIn(true);
        fetchUserBundle(current.user.id);
      } else {
        setSession(null);
        setIsLoggedIn(false);
      }
      setAuthReady(true);
    }).catch(() => {
      if (mounted) setAuthReady(true);
    });

    fetchTopDonors();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const fetchUserBundle = async (userId: string) => {
    const [profileRes, rolesRes, pointsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, avatar_url, blood_group, availability_status, is_donor, is_founder, phone, atoll, island, district, last_donation_date")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId),
      supabase
        .from("donor_points")
        .select("total_points")
        .eq("donor_id", userId)
        .maybeSingle(),
    ]);

    if (profileRes.data) {
      setProfile(profileRes.data as unknown as Profile);
    }

    const roles = (rolesRes.data || []).map((r: any) => r.role);
    setIsAdmin(roles.includes("admin"));
    setIsHospital(roles.includes("hospital"));
    setIsMerchant(roles.includes("merchant"));
    setTotalPoints(pointsRes.data?.total_points ?? 0);
  };

  const fetchTopDonors = async () => {
    const { data: profileDonors } = await (supabase as any)
      .from("profiles")
      .select("*")
      .eq("is_donor", true);

    const { data: directoryDonors } = await supabase
      .from("donor_directory")
      .select("*");

    const unlinkedDirectoryDonors = (directoryDonors || []).filter((d: any) => !d.linked_profile_id);
    const profileDonorsList = (profileDonors || []).map((d: any) => ({ ...d, source: "profile", is_registered: true }));
    const directoryDonorsList = unlinkedDirectoryDonors.map((d: any) => ({ ...d, source: "directory", is_registered: false }));

    const profileIds = profileDonorsList.map(d => d.id);
    const directoryIds = directoryDonorsList.map(d => d.id);

    const [profileCountsResult, directoryCountsResult] = await Promise.all([
      profileIds.length > 0
        ? supabase.rpc("get_bulk_donation_counts", { donor_ids: profileIds })
        : { data: [] },
      directoryIds.length > 0
        ? supabase.rpc("get_bulk_directory_donation_counts", { donor_ids: directoryIds })
        : { data: [] }
    ]);

    const profileCountMap = new Map((profileCountsResult.data || []).map((r: any) => [r.donor_id, r.donation_count]));
    const directoryCountMap = new Map((directoryCountsResult.data || []).map((r: any) => [r.donor_id, r.donation_count]));

    const allDonors = [
      ...profileDonorsList.map(d => ({ ...d, donation_count: profileCountMap.get(d.id) || 0 })),
      ...directoryDonorsList.map(d => ({ ...d, donation_count: directoryCountMap.get(d.id) || 0 }))
    ];

    const top5 = allDonors
      .sort((a: any, b: any) => (b.donation_count || 0) - (a.donation_count || 0))
      .slice(0, 5);

    setTopDonors(top5);
  };

  const refreshProfile = () => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) fetchUserBundle(user.id);
    });
  };

  const refreshTopDonors = () => {
    fetchTopDonors();
  };

  return (
    <DonorContext.Provider
      value={{
        profile,
        topDonors,
        isLoggedIn,
        session,
        authReady,
        isAdmin,
        isHospital,
        isMerchant,
        totalPoints,
        refreshProfile,
        refreshTopDonors,
      }}
    >
      {children}
    </DonorContext.Provider>
  );
};

export const useDonor = () => {
  const context = useContext(DonorContext);
  if (context === undefined) {
    throw new Error("useDonor must be used within a DonorProvider");
  }
  return context;
};
