/// <reference path="../deno.d.ts" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Every role that belongs to someone who works here (everything except 'client')
const staffRoles = ['employee', 'manager', 'hr', 'accountant', 'department_head', 'crm', 'sales', 'b2b_coordinator']

const deny = (status: number, error: string) =>
  new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })

// What the database says about an account. Roles come from tables only: user_metadata can be edited by its owner.
async function readAccount(db: any, id: string | null, email?: string | null) {
  const cleanEmail = (email || '').trim().toLowerCase()
  const find = async (table: string, columns: string) => {
    const rows: any[] = []
    for (const [column, value] of [['id', id], ['email', cleanEmail]]) {
      if (!value) continue
      const { data, error } = await db.from(table).select(columns).eq(column, value)
      if (error) throw error
      rows.push(...(data || []))
    }
    return rows
  }
  const profiles = await find('profiles', 'role, secondary_roles')
  const records = await find('hr_employees', 'status')
  const roles: string[] = profiles.flatMap((p: any) => [p.role, ...(p.secondary_roles || [])])
  return {
    roles,
    isStaff: roles.some((r) => staffRoles.includes(r)),
    hasStaffRecord: records.length > 0,
    inactive: records.some((r: any) => r.status === 'inactive')
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

    if (!supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: 'Missing SUPABASE_SERVICE_ROLE_KEY' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Who is asking? The public key alone is not enough: there must be a signed-in staff member.
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: session } = await supabaseAdmin.auth.getUser(token)
    const caller = session?.user
    if (!caller) return deny(401, 'Please sign in again.')

    const own = await readAccount(supabaseAdmin, caller.id)
    const byEmail = await readAccount(supabaseAdmin, null, caller.email)
    if (own.inactive || byEmail.inactive) return deny(403, 'This account is deactivated.')
    if (!own.isStaff) return deny(403, 'Only staff can do this.')
    const isManager = own.roles.includes('manager')
    const isAdmin = isManager || own.roles.includes('hr')

    const body = await req.json()
    const { action, email, password, full_name, role, department_id, secondary_roles, user_id } = body

    const adminOnly = ['upsert_recruit', 'update_recruit', 'delete_recruit', 'upload_storage_file', 'delete']
    if ((adminOnly.includes(action) || body.delete === true) && !isAdmin) {
      return deny(403, 'Only a manager or HR can do this.')
    }
    if (action === 'get_recruits' && !isAdmin && !own.roles.includes('department_head')) {
      return deny(403, 'You do not have access to recruitment records.')
    }

    if (action === 'get_recruits') {
      const { data, error } = await supabaseAdmin
        .from('hr_recruits')
        .select('*')
        .order('created_at', { ascending: false })
      return new Response(
        JSON.stringify({ success: !error, data: data || [], error: error?.message }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'upsert_recruit') {
      const recruitData = body.recruit
      if (!recruitData) {
        return new Response(
          JSON.stringify({ error: 'Recruit data is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Defensively sanitize placement_status against check constraints
      if (recruitData.placement_status !== 'pending_placement' && recruitData.placement_status !== 'placed') {
        recruitData.placement_status = null
      }

      const { data, error } = await supabaseAdmin
        .from('hr_recruits')
        .upsert(recruitData, { onConflict: 'id' })
        .select()
        .single()
      return new Response(
        JSON.stringify({ success: !error, data, error: error?.message }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'update_recruit') {
      const { recruit_id, updates } = body
      if (!recruit_id || !updates) {
        return new Response(
          JSON.stringify({ error: 'recruit_id and updates are required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Defensively sanitize placement_status against check constraints
      if (updates.placement_status !== undefined && updates.placement_status !== 'pending_placement' && updates.placement_status !== 'placed') {
        updates.placement_status = null
      }

      const { data, error } = await supabaseAdmin
        .from('hr_recruits')
        .update(updates)
        .eq('id', recruit_id)
        .select()
        .single()
      return new Response(
        JSON.stringify({ success: !error, data, error: error?.message }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'upload_storage_file') {
      const { bucket, file_path, file_base64, content_type } = body
      if (!bucket || !file_path || !file_base64) {
        return new Response(
          JSON.stringify({ error: 'bucket, file_path and file_base64 are required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // This action writes past the storage rules, so it is limited to the one use it has: CVs
      if (bucket !== 'resumes' || String(file_path).includes('..')) {
        return deny(403, 'Files can only be uploaded to the resumes folder.')
      }

      // Ensure bucket exists
      try {
        await supabaseAdmin.storage.createBucket(bucket, { public: false })
      } catch { }

      const binaryStr = atob(file_base64)
      const bytes = new Uint8Array(binaryStr.length)
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i)
      }

      const { data, error } = await supabaseAdmin.storage
        .from(bucket)
        .upload(file_path, bytes, {
          contentType: content_type || 'application/octet-stream',
          upsert: true
        })

      if (error) {
        return new Response(
          JSON.stringify({ success: false, error: error.message }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { data: publicUrlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(file_path)

      return new Response(
        JSON.stringify({ success: true, url: publicUrlData.publicUrl }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'delete_recruit') {
      const { recruit_id } = body
      if (recruit_id) {
        await supabaseAdmin.from('hr_recruits').delete().eq('id', recruit_id)
      }
      return new Response(
        JSON.stringify({ success: true, message: 'Recruit deleted' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'delete' || body.delete === true) {
      let targetUserId = user_id
      const cleanEmail = (email || '').trim().toLowerCase()

      if (!targetUserId && cleanEmail) {
        const { data, error: listErr } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
        if (!listErr && data?.users) {
          const found = data.users.find((u: any) => u.email?.toLowerCase() === cleanEmail)
          if (found) targetUserId = found.id
        }
      }

      if (targetUserId === caller.id) return deny(400, 'You cannot delete your own account.')
      const target = await readAccount(supabaseAdmin, targetUserId || null, cleanEmail)
      if (target.roles.includes('manager') && !isManager) {
        return deny(403, 'Only a manager can delete a manager account.')
      }

      if (targetUserId) {
        try {
          await supabaseAdmin.from('services').update({ employee_id: null }).eq('employee_id', targetUserId)
          await supabaseAdmin.from('clients').update({ assigned_employee_id: null }).eq('assigned_employee_id', targetUserId)
          await supabaseAdmin.from('hr_leave_requests').delete().eq('employee_id', targetUserId)
          await supabaseAdmin.from('hr_leave_balances').delete().eq('employee_id', targetUserId)
          await supabaseAdmin.from('hr_attendance').delete().eq('employee_id', targetUserId)
          await supabaseAdmin.from('hr_employees').delete().eq('id', targetUserId)
          await supabaseAdmin.from('profiles').delete().eq('id', targetUserId)
          const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(targetUserId)
          if (authDelErr && !/not found/i.test(authDelErr.message)) {
            return deny(400, 'The login could not be deleted: ' + authDelErr.message)
          }
        } catch (delErr: any) {
          console.warn('Cascade delete notice in manage-auth:', delErr.message)
        }
      }

      return new Response(
        JSON.stringify({ success: true, message: 'User deleted successfully' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!email) {
      return new Response(
        JSON.stringify({ error: 'Email is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const cleanEmail = email.trim().toLowerCase()

    // Map system access role to a valid database role constraint
    const validRoles = ['employee', 'manager', 'hr', 'accountant', 'client', 'department_head', 'crm', 'sales', 'b2b_coordinator']
    const safeRole = validRoles.includes(role) ? role : 'employee'
    const actualJobTitle = body.job_title || (validRoles.includes(role) ? 'Staff Member' : role)

    // 1. Efficient user lookup / creation
    let userId: string | null = null

    // Check existing profile first (fast indexed lookup)
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('email', cleanEmail)
      .maybeSingle()

    // Ensure secondary roles array contains primary role and valid items
    const rawSecondary = !isAdmin ? [] : Array.isArray(secondary_roles) ? secondary_roles : (secondary_roles ? [secondary_roles] : [])
    const cleanSecondaryRoles = Array.from(new Set([safeRole, ...rawSecondary].filter(r => validRoles.includes(r))))

    // What may this caller do to this email address?
    const refusal = (target: { isStaff: boolean; hasStaffRecord: boolean; roles: string[] }) => {
      const targetIsStaff = target.isStaff || target.hasStaffRecord
      if (!isAdmin && (safeRole !== 'client' || targetIsStaff)) {
        return 'Only a manager or HR can create or change staff accounts.'
      }
      if (safeRole === 'client' && targetIsStaff) {
        return 'This email belongs to a staff account. Use a different email for the client.'
      }
      if (!isManager && (target.roles.includes('manager') || cleanSecondaryRoles.includes('manager'))) {
        return 'Only a manager can create or change a manager account.'
      }
      return ''
    }
    // A new password for a login that already exists locks its owner out, so few people may set one
    const mayResetPassword = isAdmin || own.roles.includes('crm')
    const hasLogin = 'This client already has a login. Ask CRM, HR or the manager to send a new password.'

    const refused = refusal(await readAccount(supabaseAdmin, existingProfile?.id || null, cleanEmail))
    if (refused) return deny(403, refused)
    if (existingProfile?.id && password && !mayResetPassword) return deny(403, hasLogin)

    if (existingProfile?.id) {
      userId = existingProfile.id
      const updateData: any = {
        user_metadata: {
          full_name,
          role: safeRole,
          department_id,
          secondary_roles: cleanSecondaryRoles
        }
      }
      if (password) {
        updateData.password = password
      }
      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, updateData)
      if (updateErr) console.warn('Auth user update notice:', updateErr.message)
    } else {
      // Create new Auth User
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: password || 'TempPass@' + Math.floor(1000 + Math.random() * 9000),
        email_confirm: true,
        user_metadata: {
          full_name,
          role: safeRole,
          department_id,
          secondary_roles: cleanSecondaryRoles
        }
      })

      if (createErr) {
        // If user already exists in auth.users, fetch from listUsers
        if (createErr.message?.toLowerCase().includes('already') || createErr.status === 422) {
          const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
          const matched = listData?.users?.find((u: any) => u.email?.toLowerCase() === cleanEmail)
          if (matched) {
            // A login without a profile row: its metadata may still show it is a staff or manager login
            const known = await readAccount(supabaseAdmin, matched.id)
            const claimed = matched.user_metadata?.role
            const stillRefused = refusal({
              roles: claimed ? [...known.roles, claimed] : known.roles,
              isStaff: known.isStaff || staffRoles.includes(claimed),
              hasStaffRecord: known.hasStaffRecord
            })
            if (stillRefused) return deny(403, stillRefused)
            if (password && !mayResetPassword) return deny(403, hasLogin)
            userId = matched.id
            if (password) {
              await supabaseAdmin.auth.admin.updateUserById(userId, { password })
            }
          } else {
            throw createErr
          }
        } else {
          throw createErr
        }
      } else {
        userId = created.user.id
      }
    }

    if (!userId) {
      throw new Error('Failed to resolve or create Auth User ID')
    }

    // 2. Ensure profile record is upserted with valid role
    const profileData: any = {
      id: userId,
      email: cleanEmail,
      role: safeRole,
      department_id: department_id || 'audit',
      secondary_roles: cleanSecondaryRoles
    }
    if (full_name) profileData.full_name = full_name
    if (body.client_type) profileData.client_type = body.client_type
    if (body.company_name) profileData.company_name = body.company_name
    if (body.phone) profileData.phone = body.phone

    const { error: profErr } = await supabaseAdmin.from('profiles').upsert(profileData, { onConflict: 'id' })

    if (profErr) {
      console.warn('Profiles upsert warning:', profErr.message)
    }

    // 3. If employee/staff, ensure hr_employees record is upserted with full dossier info
    if (safeRole !== 'client') {
      const hrData: any = {
        id: userId,
        email: cleanEmail,
        dept: body.dept || department_id || 'Audit',
        department_id: department_id || 'audit',
        accessrole: safeRole,
        status: 'active',
        secondary_roles: cleanSecondaryRoles
      }
      if (full_name) hrData.full_name = full_name
      if (body.phone) hrData.phone = body.phone
      if (body.job_title || !existingProfile?.id) hrData.role = actualJobTitle
      if (body.basic_salary !== undefined) hrData.basic_salary = Number(body.basic_salary)
      if (body.joined_date) hrData.joined_date = body.joined_date
      if (body.immediate_supervisor) hrData.immediate_supervisor = body.immediate_supervisor
      if (body.employee_type) hrData.employee_type = body.employee_type

      try {
        await supabaseAdmin.from('hr_employees').upsert(hrData, { onConflict: 'id' })
      } catch (hrErr: any) {
        console.warn('hr_employees upsert warning in manage-auth:', hrErr.message)
      }

      // 4. Ensure initial leave balances exist for staff
      try {
        await supabaseAdmin.from('hr_leave_balances').upsert({
          employee_id: userId,
          annual: 30,
          sick: 15,
          maternity: 98,
          paternity: 7
        }, { onConflict: 'employee_id', ignoreDuplicates: true })
      } catch { }
    }

    return new Response(
      JSON.stringify({
        success: !profErr,
        userId,
        user: { id: userId },
        ...(profErr ? { profileError: profErr.message, error: profErr.message } : {})
      }),
      { status: profErr ? 400 : 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
