import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.86.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};


function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { pin } = await req.json();

    if (!pin) {
      return new Response(
        JSON.stringify({ success: false, error: 'PIN is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    const { data: rl } = await supabase.rpc('check_rate_limit', {
      p_bucket: 'merchant_pin:' + ip,
      p_max_attempts: 10,
      p_window_seconds: 900,
    });
    if (rl && rl.allowed === false) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many PIN attempts. Please wait 15 minutes and try again.' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch active merchants and compare PINs in constant time
    const { data: activeMerchants, error: fetchError } = await supabase
      .from('merchant_accounts')
      .select('id, name, is_active, pin')
      .eq('is_active', true);
    const pinStr = String(pin).trim();
    const matched = (activeMerchants || []).find((m: any) => typeof m.pin === 'string' && constantTimeEqual(m.pin, pinStr));
    const merchant = matched ? { id: matched.id, name: matched.name, is_active: matched.is_active } : null;

    if (fetchError) {
      console.error('Database error:', fetchError);
      return new Response(
        JSON.stringify({ success: false, error: 'Database error occurred' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!merchant) {
      // Don't log the actual PIN for security
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid PIN' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        merchant_id: merchant.id,
        merchant_name: merchant.name,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in verify-merchant-pin:', error);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});