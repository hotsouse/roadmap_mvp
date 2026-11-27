import { createClient } from '@supabase/supabase-js'

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const publicKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY)?.trim()

function configuredUrl(value: string | undefined) {
  if (!value || value.includes('YOUR_PROJECT')) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
      ? url.href : null
  } catch { return null }
}

const url = configuredUrl(projectUrl)
const key = publicKey && !publicKey.startsWith('YOUR_') && !publicKey.startsWith('sb_secret_') ? publicKey : null
export const supabase = url && key ? createClient(url, key) : null
