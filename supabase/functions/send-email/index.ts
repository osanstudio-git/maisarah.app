/// <reference path="../deno.d.ts" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// Every role that belongs to someone who works here (everything except 'client')
const staffRoles = ['employee', 'manager', 'hr', 'accountant', 'department_head', 'crm', 'sales', 'b2b_coordinator']

// null when the request comes from a signed-in, active staff member, otherwise why it is refused
async function refusalFor(req: Request): Promise<{ status: number; error: string } | null> {
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const { data: session } = await db.auth.getUser(token)
  const caller = session?.user
  if (!caller) return { status: 401, error: 'Please sign in again.' }

  const { data: profile, error } = await db.from('profiles').select('role, secondary_roles').eq('id', caller.id).maybeSingle()
  if (error) throw error
  const roles: string[] = [profile?.role, ...(profile?.secondary_roles || [])]
  if (!roles.some((r) => staffRoles.includes(r))) return { status: 403, error: 'Only staff can send email.' }

  const { data: records, error: hrError } = await db.from('hr_employees').select('status').or(`id.eq.${caller.id},email.eq."${(caller.email || '').toLowerCase()}"`)
  if (hrError) throw hrError
  if (records?.some((r: any) => r.status === 'inactive')) return { status: 403, error: 'This account is deactivated.' }
  return null
}

Deno.serve(async (req: Request) => {
  // Handle CORS preflight requests for browser security
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // Only staff may send: without this anyone on the internet could send email in the company's name
    const refusal = await refusalFor(req)
    if (refusal) {
      return new Response(
        JSON.stringify({ success: false, error: refusal.error }),
        { status: refusal.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 1. Fetch the secret API Key securely in Deno runtime
    const apiKey = Deno.env.get('RESEND_API_KEY')
    if (!apiKey) {
      console.error('RESEND_API_KEY is not configured in Supabase environment secrets.')
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Missing RESEND_API_KEY environment secret on Supabase',
          details: 'Please set RESEND_API_KEY in your Supabase project settings -> Edge Functions -> Secrets.'
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 2. Parse request body parameters
    let body: any
    try {
      body = await req.json()
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid JSON request payload' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { to, subject, html } = body || {}

    if (!to || !subject || !html) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required parameters: to, subject, or html in request body' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 3. Clean recipient list
    const recipients = (Array.isArray(to) ? to : [to])
      .map((email: unknown) => String(email || '').trim().toLowerCase())
      .filter(Boolean)

    if (recipients.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'No valid recipient email addresses provided' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. Send email request securely via Resend API
    // If no custom domain is verified in Resend yet, 'onboarding@resend.dev' works automatically for testing
    const defaultSender = Deno.env.get('RESEND_FROM_EMAIL') || 'Maisarah <onboarding@resend.dev>'
    
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: defaultSender,
        to: recipients,
        subject,
        html,
      }),
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      console.warn('Resend API response error:', data)
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: data?.message || 'Failed to send email via Resend',
          statusCode: response.status,
          details: data
        }),
        { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ success: true, data }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    console.error('Unhandled edge function exception in send-email:', error)
    return new Response(
      JSON.stringify({ success: false, error: error?.message || 'Internal Edge Function Error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
