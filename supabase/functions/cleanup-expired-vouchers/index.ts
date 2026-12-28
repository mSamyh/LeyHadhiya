import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.86.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      serviceRoleKey
    );

    // Authorize caller: service role key, configured cron secret, or admin user JWT
    const constantTimeEq = (a: string, b: string): boolean => {
      if (!a || !b || a.length !== b.length) return false;
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
      return diff === 0;
    };

    const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cronHeader = (req.headers.get('x-cron-secret') || '').trim();

    let authorized = false;
    if (bearer && serviceRoleKey && constantTimeEq(bearer, serviceRoleKey)) {
      authorized = true;
    }
    if (!authorized && cronHeader) {
      const envCronSecret = Deno.env.get('CRON_SECRET') || '';
      if (envCronSecret && constantTimeEq(cronHeader, envCronSecret)) {
        authorized = true;
      } else {
        const { data: dbCronSecret } = await supabase.rpc('get_app_secret', { p_name: 'VOUCHER_CRON_SECRET' });
        if (typeof dbCronSecret === 'string' && dbCronSecret && constantTimeEq(cronHeader, dbCronSecret)) {
          authorized = true;
        }
      }
    }
    if (!authorized && bearer) {
      const { data: authData, error: authErr } = await supabase.auth.getUser(bearer);
      if (!authErr && authData?.user?.id) {
        const { data: adminRole } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', authData.user.id)
          .eq('role', 'admin')
          .maybeSingle();
        if (adminRole) {
          authorized = true;
        } else {
          return new Response(
            JSON.stringify({ error: 'Forbidden: admin access required' }),
            { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      }
    }
    if (!authorized) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Starting expired voucher cleanup...');

    // Atomically transition expired 'pending' vouchers to 'expired' so concurrent runs cannot double-refund
    const { data: expiredVouchers, error: updateError } = await supabase
      .from('redemption_history')
      .update({ status: 'expired' })
      .eq('status', 'pending')
      .lt('expires_at', new Date().toISOString())
      .select('id, donor_id, points_spent, voucher_code, expires_at');

    if (updateError) {
      console.error('Error transitioning expired vouchers:', updateError);
      throw updateError;
    }

    let refundedCount = 0;

    if (expiredVouchers && expiredVouchers.length > 0) {
      for (const voucher of expiredVouchers) {
        // Insert refund transaction; DB trigger sync_donor_points_from_transactions updates donor_points authoritatively
        const { error: txError } = await supabase
          .from('points_transactions')
          .insert({
            donor_id: voucher.donor_id,
            points: voucher.points_spent,
            transaction_type: 'refunded',
            description: `Voucher expired - points auto-refunded (${voucher.voucher_code})`,
            related_redemption_id: voucher.id,
          });

        if (txError) {
          console.error(`Failed to log refund for voucher ${voucher.voucher_code}:`, txError);
          continue;
        }
        refundedCount++;
      }
    }

    // Delete vouchers that have been expired for more than 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const { data: oldExpiredVouchers, error: deleteError } = await supabase
      .from('redemption_history')
      .delete()
      .eq('status', 'expired')
      .lt('expires_at', sevenDaysAgo.toISOString())
      .select('voucher_code');

    if (deleteError) {
      console.error('Error deleting old expired vouchers:', deleteError);
    }

    const summary = {
      expired_and_refunded: refundedCount,
      deleted_old_vouchers: oldExpiredVouchers?.length || 0,
      timestamp: new Date().toISOString(),
    };

    return new Response(
      JSON.stringify({ success: true, message: 'Cleanup completed successfully', ...summary }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in cleanup-expired-vouchers function:', error);
    return new Response(
      JSON.stringify({ error: 'Cleanup failed', details: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
