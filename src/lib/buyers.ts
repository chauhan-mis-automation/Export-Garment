import { supabase } from './supabase'

export type CommPref = 'email' | 'whatsapp' | 'phone'

export type BuyerContact = {
  id?: string
  name: string
  designation: string | null
  email: string | null
  phone: string | null
}

export type Buyer = {
  id: string
  legal_name: string
  country: string
  address: string | null
  website: string | null
  communication_preferences: CommPref[]
  payment_terms: string | null
  currency: string
  shipping_preferences: string | null
  quality_requirements: string | null
  is_active: boolean
  created_at: string
  contacts: BuyerContact[]
}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD', 'JPY', 'AED']

export const COMM_PREFS: { value: CommPref; label: string }[] = [
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'phone', label: 'Phone' },
]

/** Sirf suggestions — user kuch bhi likh sakta hai */
export const PAYMENT_TERM_SUGGESTIONS = [
  'T/T 30% advance, 70% against BL copy',
  'T/T 100% against BL copy',
  'L/C at sight',
  'L/C 60 days',
  'D/P at sight',
  'Net 30 days',
  'Net 60 days',
]

export const COUNTRY_SUGGESTIONS = [
  'United States', 'United Kingdom', 'Germany', 'France', 'Spain', 'Italy', 'Netherlands', 'Sweden', 'Denmark',
  'Canada', 'Australia', 'Japan', 'United Arab Emirates', 'Saudi Arabia', 'South Africa', 'India',
]

/** Buyer edit karne ka right (RLS se match) */
export const BUYER_EDIT_ROLES = ['super_admin', 'director', 'sales_manager']

export async function fetchBuyers(): Promise<Buyer[]> {
  const { data, error } = await supabase
    .from('buyers')
    .select('*, contacts:buyer_contacts(id, name, designation, email, phone)')
    .order('legal_name')
  if (error) throw error
  return data as Buyer[]
}

export type BuyerInput = Omit<Buyer, 'id' | 'is_active' | 'created_at' | 'contacts'> & { id?: string }

export async function saveBuyer(buyer: BuyerInput, contacts: BuyerContact[]): Promise<string> {
  const { data, error } = await supabase.rpc('save_buyer', { p_buyer: buyer, p_contacts: contacts })
  if (error) {
    if (error.code === '23505') throw new Error('A buyer with this legal name already exists.')
    if (error.code === '42501') throw new Error('You do not have permission to add or edit buyers.')
    throw new Error(error.message)
  }
  return data as string
}

export async function setBuyerActive(id: string, is_active: boolean) {
  const { error } = await supabase.from('buyers').update({ is_active }).eq('id', id)
  if (error) throw new Error(error.message)
}
