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
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { redemption_id } = await req.json();
    if (!redemption_id) {
      return new Response(
        JSON.stringify({ error: 'Redemption ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Atomically delete ONLY if owned by user AND status is still 'pending' (prevents double-refunds on expired/cancelled/verified vouchers)
    const { data: deleted, error: deleteError } = await supabaseAdmin
      .from('redemption_history')
      .delete()
      .eq('id', redemption_id)
      .eq('donor_id', user.id)
      .eq('status', 'pending')
      .select('id, donor_id, points_spent, voucher_code')
      .maybeSingle();

    if (deleteError) {
      console.error('Error deleting redemption:', deleteError);
      return new Response(
        JSON.stringify({ error: 'Failed to cancel voucher' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!deleted) {
      return new Response(
        JSON.stringify({ error: 'Only your own pending vouchers can be cancelled and refunded' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Insert refund transaction; DB trigger sync_donor_points_from_transactions updates donor_points authoritatively
    const { error: txError } = await supabaseAdmin
      .from('points_transactions')
      .insert({
        donor_id: user.id,
        points: deleted.points_spent,
        transaction_type: 'refunded',
        description: `Voucher cancelled - points refunded (${deleted.voucher_code})`,
        related_redemption_id: redemption_id,
      });

    if (txError) {
      console.error('Error recording refund transaction:', txError);
      return new Response(
        JSON.stringify({ error: 'Voucher cancelled but refund logging failed' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Voucher ${deleted.voucher_code} cancelled by user ${user.id}, ${deleted.points_spent} points refunded`);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Voucher cancelled and points refunded',
        points_refunded: deleted.points_spent
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in delete-voucher function:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
