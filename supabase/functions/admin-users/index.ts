// Supabase Edge Function: admin-users
// Sirf Super Admin call kar sakta hai.
// Actions: create | update | reset_password
//
// Deploy: Supabase Dashboard -> Edge Functions -> Deploy a new function -> "Via Editor"
//         naam: admin-users, yeh poora code paste karke Deploy.
//         Function settings mein "Verify JWT" OFF rakho (function khud token check karta hai).

import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}
const fail = (message: string, status = 400) => json({ error: message }, status)

const USERNAME_RE = /^[a-z0-9._]{3,30}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^[0-9+\-\s]{7,15}$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail('Method not allowed', 405)

  const url = Deno.env.get('SUPABASE_URL')
  // Naya secret key (sb_secret_...) pehle, warna purana service_role key
  let serviceKey: string | undefined
  try {
    serviceKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')['default']
  } catch {
    /* ignore */
  }
  serviceKey ??= Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return fail('Server config missing (secret key).', 500)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // ---- 1. Caller kaun hai? Super Admin hai ya nahi? ----
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return fail('Login required', 401)

  const { data: userData, error: userErr } = await admin.auth.getUser(token)
  if (userErr || !userData.user) return fail('Your session has expired. Please sign in again.', 401)
  const callerId = userData.user.id

  const { data: caller } = await admin
    .from('profiles')
    .select('is_active, role:roles(code)')
    .eq('id', callerId)
    .maybeSingle()
  // deno-lint-ignore no-explicit-any
  const callerRole = (caller as any)?.role?.code
  if (!caller?.is_active || callerRole !== 'super_admin') return fail('Only a Super Admin can do this.', 403)

  // ---- 2. Action ----
  // deno-lint-ignore no-explicit-any
  let body: any
  try {
    body = await req.json()
  } catch {
    return fail('Invalid request')
  }

  const action = body?.action

  /* ---------- CREATE ---------- */
  if (action === 'create') {
    const full_name = String(body.full_name ?? '').trim()
    const username = String(body.username ?? '').trim().toLowerCase()
    const email = String(body.email ?? '').trim().toLowerCase()
    const phone = body.phone ? String(body.phone).trim() : null
    const password = String(body.password ?? '')
    const role_id = Number(body.role_id)

    if (!full_name) return fail('Full name is required.')
    if (!USERNAME_RE.test(username)) return fail('Username must be 3–30 characters: only a-z, 0-9, dot or underscore.')
    if (!EMAIL_RE.test(email)) return fail('Invalid email.')
    if (phone && !PHONE_RE.test(phone)) return fail('Invalid phone number.')
    if (password.length < 8) return fail('Password must be at least 8 characters.')
    if (!role_id) return fail('Select a role.')

    const { data: dupU } = await admin.from('profiles').select('id').eq('username', username).limit(1)
    if (dupU?.length) return fail('This username is already taken.')
    const { data: dupE } = await admin.from('profiles').select('id').eq('email', email).limit(1)
    if (dupE?.length) return fail('This email is already in use.')

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // koi verification email nahi
      user_metadata: { full_name, username },
    })
    if (createErr || !created.user) {
      const msg = createErr?.message ?? ''
      return fail(/already|registered|exists/i.test(msg) ? 'This email is already registered.' : `Could not create user: ${msg}`)
    }

    const { error: profErr } = await admin
      .from('profiles')
      .insert({ id: created.user.id, full_name, username, email, phone, role_id })
    if (profErr) {
      await admin.auth.admin.deleteUser(created.user.id) // rollback
      return fail(`Could not create profile: ${profErr.message}`)
    }
    return json({ ok: true, id: created.user.id })
  }

  /* ---------- UPDATE (name, username, phone, role, active) ---------- */
  if (action === 'update') {
    const id = String(body.id ?? '')
    if (!id) return fail('User id missing')

    // deno-lint-ignore no-explicit-any
    const patch: Record<string, any> = {}
    if (body.full_name !== undefined) {
      const v = String(body.full_name).trim()
      if (!v) return fail('Full name is required.')
      patch.full_name = v
    }
    if (body.username !== undefined) {
      const v = String(body.username).trim().toLowerCase()
      if (!USERNAME_RE.test(v)) return fail('Username must be 3–30 characters: only a-z, 0-9, dot or underscore.')
      const { data: d } = await admin.from('profiles').select('id').eq('username', v).neq('id', id)
      if (d?.length) return fail('This username is already taken.')
      patch.username = v
    }
    if (body.phone !== undefined) {
      const v = body.phone ? String(body.phone).trim() : null
      if (v && !PHONE_RE.test(v)) return fail('Invalid phone number.')
      patch.phone = v
    }
    if (body.role_id !== undefined) patch.role_id = Number(body.role_id)
    if (body.is_active !== undefined) patch.is_active = !!body.is_active

    if (id === callerId && (patch.is_active === false || (patch.role_id !== undefined))) {
      const { data: me } = await admin.from('profiles').select('role_id').eq('id', id).single()
      if (patch.is_active === false) return fail('You cannot deactivate yourself.')
      if (patch.role_id !== me?.role_id) return fail('You cannot change your own role.')
    }

    const { error } = await admin.from('profiles').update(patch).eq('id', id)
    if (error) return fail(error.message)

    // Deactivate = login band (ban), Activate = ban hatao
    if (patch.is_active !== undefined) {
      await admin.auth.admin.updateUserById(id, { ban_duration: patch.is_active ? 'none' : '876000h' })
    }
    return json({ ok: true })
  }

  /* ---------- RESET PASSWORD ---------- */
  if (action === 'reset_password') {
    const id = String(body.id ?? '')
    const password = String(body.password ?? '')
    if (!id) return fail('User id missing')
    if (password.length < 8) return fail('Password must be at least 8 characters.')
    const { error } = await admin.auth.admin.updateUserById(id, { password })
    if (error) return fail(error.message)
    return json({ ok: true })
  }

  return fail('Unknown action')
})
