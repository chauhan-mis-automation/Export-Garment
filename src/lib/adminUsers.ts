import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type Role = { id: number; code: string; name: string; description: string | null }

export type UserRow = {
  id: string
  full_name: string
  username: string
  email: string
  phone: string | null
  is_active: boolean
  created_at: string
  role_id: number
  role: { code: string; name: string } | null
}

export async function fetchRoles(): Promise<Role[]> {
  const { data, error } = await supabase.from('roles').select('id, code, name, description').order('id')
  if (error) throw error
  return data as Role[]
}

export async function fetchUsers(): Promise<UserRow[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, username, email, phone, is_active, created_at, role_id, role:roles(code, name)')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as unknown as UserRow[]
}

/** Edge Function `admin-users` ko call karta hai; server ka error message seedha throw karta hai */
async function callAdmin(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null)
      throw new Error(payload?.error ?? 'Request failed.')
    }
    throw new Error('Could not reach the server. Is the "admin-users" Edge Function deployed?')
  }
  if (data?.error) throw new Error(data.error)
  return data
}

export type NewUser = {
  full_name: string
  username: string
  email: string
  phone: string | null
  password: string
  role_id: number
}

export const createUser = (u: NewUser) => callAdmin({ action: 'create', ...u })

export const updateUser = (
  id: string,
  patch: Partial<Pick<UserRow, 'full_name' | 'username' | 'phone' | 'role_id' | 'is_active'>>,
) => callAdmin({ action: 'update', id, ...patch })

export const resetPassword = (id: string, password: string) => callAdmin({ action: 'reset_password', id, password })
