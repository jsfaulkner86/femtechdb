/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface UrlCheckResult {
  id: string;
  name: string;
  url: string;
  status: 'valid' | 'broken' | 'redirect' | 'timeout' | 'error';
  statusCode?: number;
  redirectUrl?: string;
  error?: string;
}

// --- Outbound request guard -------------------------------------------------
// Company URLs can be written by founders, so they are untrusted: only plain
// public web addresses may be requested from the server.
function isPrivateIPv4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIPv6(ip: string): boolean {
  const v = ip.toLowerCase();
  if (v === '::' || v === '::1') return true;
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return (
    v.startsWith('::ffff:') || v.startsWith('64:ff9b:') ||
    v.startsWith('fc') || v.startsWith('fd') ||
    /^fe[89ab]/.test(v) || v.startsWith('ff')
  );
}

async function getUnsafeUrlReason(rawUrl: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'Not a valid URL';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'Only http and https URLs are checked';
  if (parsed.username || parsed.password) return 'URLs with credentials are not checked';
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return 'Only standard web ports are checked';

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  // IP literals (v4, v6, decimal/hex forms) are never company websites
  if (host.startsWith('[') || host.includes(':') || /^[0-9.]+$/.test(host) || /^0x/.test(host)) {
    return 'IP addresses are not checked';
  }
  if (
    !host.includes('.') || host === 'localhost' ||
    /\.(local|localhost|internal|lan|home|corp|intranet|test|invalid|example)$/.test(host)
  ) {
    return 'Internal host names are not checked';
  }

  // Refuse names that resolve to private, loopback, link-local or metadata addresses
  let resolvedAny = false;
  for (const type of ['A', 'AAAA'] as const) {
    let addresses: string[] = [];
    try {
      addresses = await Deno.resolveDns(host, type);
    } catch {
      continue; // no record of this type
    }
    for (const address of addresses) {
      resolvedAny = true;
      if (type === 'A' ? isPrivateIPv4(address) : isPrivateIPv6(address)) {
        return 'Host resolves to a non-public address';
      }
    }
  }
  if (!resolvedAny) return 'Host name could not be resolved';
  return null;
}

async function checkUrl(url: string): Promise<{ status: string; statusCode?: number; redirectUrl?: string; error?: string }> {
  try {
    const unsafeReason = await getUnsafeUrlReason(url);
    if (unsafeReason) {
      return { status: 'error', error: unsafeReason };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FemTechDB/1.0; +https://femtechdb.lovable.app)'
      }
    });
    
    clearTimeout(timeoutId);
    
    if (response.status >= 300 && response.status < 400) {
      const redirectUrl = response.headers.get('location');
      return { status: 'redirect', statusCode: response.status, redirectUrl: redirectUrl || undefined };
    }
    
    if (response.status >= 200 && response.status < 300) {
      return { status: 'valid', statusCode: response.status };
    }
    
    if (response.status >= 400) {
      return { status: 'broken', statusCode: response.status };
    }
    
    return { status: 'valid', statusCode: response.status };
  } catch (error) {
    if (error instanceof Error) {
      if (error.name === 'AbortError') {
        return { status: 'timeout', error: 'Request timed out' };
      }
      return { status: 'error', error: error.message };
    }
    return { status: 'error', error: 'Unknown error' };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  console.log('========================================');
  console.log('URL Validator - START');
  console.log('========================================');

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    
    // Authenticate the request - require admin role
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized - no authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Create auth client to verify user
    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });
    
    const { data: { user }, error: authError } = await supabaseAuth.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized - invalid token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if user has admin role
    const { data: hasAdminRole } = await supabaseAuth.rpc('has_role', {
      _user_id: user.id,
      _role: 'admin'
    });

    if (!hasAdminRole) {
      return new Response(
        JSON.stringify({ error: 'Forbidden - admin role required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Authenticated admin user: ${user.id}`);

    // Use service role client for database operations
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Parse and validate request body
    let batchSize = 50;
    let offset = 0;
    let urlType: 'website' | 'source' | 'both' = 'website';
    
    const VALID_URL_TYPES = ['website', 'source', 'both'] as const;
    const MAX_OFFSET = 10000;
    
    try {
      const body = await req.json();
      if (body.batchSize !== undefined) {
        if (typeof body.batchSize !== 'number' || !Number.isInteger(body.batchSize)) {
          return new Response(
            JSON.stringify({ error: 'Invalid batchSize - must be an integer' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        batchSize = Math.max(1, Math.min(body.batchSize, 100));
      }
      if (body.offset !== undefined) {
        if (typeof body.offset !== 'number' || !Number.isInteger(body.offset)) {
          return new Response(
            JSON.stringify({ error: 'Invalid offset - must be an integer' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        offset = Math.max(0, Math.min(body.offset, MAX_OFFSET));
      }
      if (body.urlType !== undefined) {
        if (!VALID_URL_TYPES.includes(body.urlType)) {
          return new Response(
            JSON.stringify({ error: `Invalid urlType - must be one of: ${VALID_URL_TYPES.join(', ')}` }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        urlType = body.urlType;
      }
    } catch {
      // No body or invalid JSON - use defaults
    }

    console.log(`Checking batch: offset=${offset}, size=${batchSize}`);

    // Get companies with URLs to check
    const { data: companies, error: fetchError } = await supabase
      .from('companies')
      .select('id, name, website_url, source_url')
      .not('website_url', 'is', null)
      .order('name')
      .range(offset, offset + batchSize - 1);

    if (fetchError) {
      throw new Error(`Failed to fetch companies: ${fetchError.message}`);
    }

    console.log(`Checking ${companies?.length || 0} companies`);

    const results: UrlCheckResult[] = [];
    const brokenUrls: UrlCheckResult[] = [];

    // Process in batches of 10
    for (let i = 0; i < (companies?.length || 0); i += 10) {
      const batch = companies?.slice(i, i + 10);
      if (batch) {
        const promises = batch.map(async (company) => {
          const websiteResult = await checkUrl(company.website_url);
          
          const result: UrlCheckResult = {
            id: company.id,
            name: company.name,
            url: company.website_url,
            status: websiteResult.status as UrlCheckResult['status'],
            statusCode: websiteResult.statusCode,
            redirectUrl: websiteResult.redirectUrl,
            error: websiteResult.error
          };
          
          return result;
        });

        const batchResults = await Promise.all(promises);
        results.push(...batchResults);
        
        for (const result of batchResults) {
          if (result.status === 'broken' || result.status === 'error') {
            brokenUrls.push(result);
          }
        }
      }
    }

    const summary = {
      total: results.length,
      valid: results.filter(r => r.status === 'valid').length,
      redirects: results.filter(r => r.status === 'redirect').length,
      broken: results.filter(r => r.status === 'broken').length,
      timeout: results.filter(r => r.status === 'timeout').length,
      errors: results.filter(r => r.status === 'error').length,
    };

    console.log('========================================');
    console.log('URL Validator - COMPLETE');
    console.log(`Summary: ${JSON.stringify(summary)}`);
    console.log('========================================');

    return new Response(
      JSON.stringify({
        success: true,
        summary,
        brokenUrls: brokenUrls.slice(0, 30),
        allResults: results.slice(0, 50)
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('URL validation error:', error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
