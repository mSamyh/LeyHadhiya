import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logActivityBackground } from "./activityLog.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "retry-after",
};

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const mins = Math.ceil(seconds / 60);
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extra },
  });
}

function normalizeMaldivesPhone(raw: string): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const local = digits.startsWith("960") && digits.length === 10 ? digits.slice(3) : digits;
  return /^[79]\d{6}$/.test(local) ? local : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const {
      phone: rawPhone,
      otp: rawOtp,
      mode = "auth", // "auth" (default: sign in or create mobile account + mint session) | "verify_only"
      full_name,
      donor_details,
    } = body;

    const phone = normalizeMaldivesPhone(rawPhone);
    const otp = String(rawOtp ?? "").trim();

    if (!phone || !/^\d{6}$/.test(otp)) {
      return new Response(
        JSON.stringify({ success: false, error: "Valid mobile number and 6-digit OTP are required." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Backend configuration missing");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // DB-backed brute-force protection (persists across cold starts / instances):
    // max 5 wrong codes per OTP (code is invalidated) and 5 wrong codes per phone
    // per 15 minutes (phone verification locked for 15 minutes).
    const { data: check, error: checkError } = await supabase.rpc("check_otp_verification", {
      p_phone: phone,
      p_otp: otp,
    });

    if (checkError || !check || typeof check.status !== "string") {
      console.error("OTP verification check failed:", checkError?.message ?? "no result");
      return json({ success: false, error: "Failed to verify OTP. Please try again." }, 500);
    }

    switch (check.status) {
      case "ok":
        break;
      case "locked": {
        const retryAfter = Math.max(1, Number(check.retry_after) || 900);
        return json(
          {
            success: false,
            error: `Too many failed attempts. This code has been cancelled. Please wait ${formatWait(retryAfter)} before trying again.`,
            retry_after: retryAfter,
            code: "RATE_LIMITED",
            locked: true,
            remainingMinutes: Math.ceil(retryAfter / 60),
          },
          429,
          { "Retry-After": String(retryAfter) }
        );
      }
      case "expired":
        return json({ success: false, error: "Code has expired. Please request a new code." }, 400);
      case "no_code":
        return json({ success: false, error: "No active code found. Please request a new code." }, 400);
      case "mismatch": {
        const remaining = Math.max(0, Number(check.remaining_attempts) || 0);
        return json(
          {
            success: false,
            error: `Invalid code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
            remainingAttempts: remaining,
          },
          400
        );
      }
      default:
        return json({ success: false, error: "Valid mobile number and 6-digit OTP are required." }, 400);
    }

    // (Code already marked verified atomically by check_otp_verification.)

    // Backwards-compatible verify_only mode
    if (mode === "verify_only") {
      logActivityBackground({
        event_type: "otp_verified",
        actor_phone: "+960 " + phone,
        target_id: phone,
        metadata: { purpose: "Phone verification (verify only)" },
      });
      return new Response(
        JSON.stringify({ success: true, phone, message: "OTP verified successfully" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    const now = new Date();

    // Unified Mobile + OTP Account Resolution
    const syntheticEmail = `960${phone}@mobile.leyhadhiya.com`;
    let userId: string;
    let authEmail: string = syntheticEmail;
    let isNewUser = false;
    let isDonor = false;

    const { data: existingProfile } = await supabase
      .from("profiles")
      .select("id, full_name, phone, user_type, is_donor, blood_group")
      .eq("phone", phone)
      .maybeSingle();

    if (existingProfile) {
      userId = existingProfile.id;
      isDonor = Boolean(existingProfile.is_donor || existingProfile.user_type === "donor" || existingProfile.user_type === "both");

      const { data: authUserRes, error: authUserErr } = await supabase.auth.admin.getUserById(userId);
      if (authUserErr || !authUserRes?.user) {
        throw new Error("Account lookup failed for verified mobile");
      }

      if (authUserRes.user.email) {
        authEmail = authUserRes.user.email;
      } else {
        await supabase.auth.admin.updateUserById(userId, { email: syntheticEmail, email_confirm: true });
        authEmail = syntheticEmail;
      }

      // Stamp phone_verified_at & optionally upgrade to donor if donor_details supplied
      const updates: Record<string, unknown> = { phone_verified_at: now.toISOString() };
      if (donor_details && donor_details.blood_group) {
        updates.is_donor = true;
        updates.user_type = "both";
        updates.blood_group = donor_details.blood_group;
        if (donor_details.full_name) updates.full_name = donor_details.full_name;
        if (donor_details.atoll) updates.atoll = donor_details.atoll;
        if (donor_details.island) updates.island = donor_details.island;
        if (donor_details.district) updates.district = donor_details.district;
        isDonor = true;
      }
      await supabase.from("profiles").update(updates).eq("id", userId);
    } else {
      // Brand new mobile account — create auth user + minimal profile (requester by default, or donor if donor_details passed)
      isNewUser = true;
      const displayName = (donor_details?.full_name || full_name || `Member ${phone.slice(-4)}`).trim();

      const { data: createdAuth, error: createErr } = await supabase.auth.admin.createUser({
        email: syntheticEmail,
        email_confirm: true,
        user_metadata: {
          phone,
          full_name: displayName,
          auth_method: "mobile_otp",
        },
      });

      if (createErr || !createdAuth?.user) {
        // Handle idempotent retry if auth user already exists for synthetic email
        const { data: listRes } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const matched = listRes?.users?.find((u) => u.email?.toLowerCase() === syntheticEmail.toLowerCase());
        if (!matched) {
          console.error("Failed to create mobile auth user:", createErr);
          throw new Error("Could not create account for mobile number");
        }
        userId = matched.id;
        authEmail = matched.email || syntheticEmail;
      } else {
        userId = createdAuth.user.id;
        authEmail = createdAuth.user.email || syntheticEmail;
      }

      const wantsDonor = Boolean(donor_details && donor_details.blood_group);
      isDonor = wantsDonor;

      const { error: profErr } = await supabase.from("profiles").upsert(
        {
          id: userId,
          full_name: displayName,
          phone,
          blood_group: wantsDonor ? donor_details.blood_group : null,
          user_type: wantsDonor ? "donor" : "receiver",
          is_donor: wantsDonor,
          is_available: wantsDonor,
          availability_status: "available",
          atoll: donor_details?.atoll || null,
          island: donor_details?.island || null,
          district: donor_details?.district || donor_details?.island || null,
          phone_verified_at: now.toISOString(),
        },
        { onConflict: "id" }
      );

      if (profErr) {
        console.error("Failed to upsert profile:", profErr);
        throw new Error("Could not save verified mobile profile");
      }
    }

    // Mint a real Supabase Auth magiclink token_hash so client establishes a genuine JWT session
    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email: authEmail,
    });

    const tokenHash = linkData?.properties?.hashed_token;
    if (linkErr || !tokenHash) {
      console.error("Failed to generate session link:", linkErr);
      throw new Error("Could not establish verified session");
    }

    logActivityBackground({
      event_type: isNewUser ? "signup" : "login",
      title: isNewUser ? "New account created (mobile OTP)" : "User logged in (mobile OTP)",
      actor_profile_id: userId,
      actor_name: existingProfile?.full_name || (donor_details?.full_name || full_name || null),
      actor_phone: "+960 " + phone,
      target_id: userId,
      metadata: {
        method: "Mobile OTP",
        user_type: isDonor ? "donor" : "receiver",
        new_account: isNewUser,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        token_hash: tokenHash,
        email: authEmail,
        user_id: userId,
        phone,
        is_new_user: isNewUser,
        is_donor: isDonor,
        message: "Mobile verified and signed in",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    console.error("Error in verify-otp:", error);
    const message = error instanceof Error ? error.message : "An unknown error occurred";
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});
