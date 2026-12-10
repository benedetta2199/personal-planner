/**
 * Client del database (Supabase). La chiave pubblica può stare nel browser: i dati sono
 * protetti dalla Row Level Security e la sessione arriva solo dopo il login con il token
 * (vedi `authStore`). Null finché VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY non
 * sono configurate: in quel caso l'app continua a usare i fogli Google.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** URL del progetto senza «/rest/v1» o barre finali (si accetta anche l'indirizzo dell'API). */
const baseUrl = (raw: string | undefined) => (raw ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')

const url = baseUrl(import.meta.env.VITE_SUPABASE_URL)
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()

export const db: SupabaseClient | null = url && key
  ? createClient(url, key, {
      auth: { storageKey: 'gp.db.auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null
