import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

function isPrivateKey(key: string) {
  if (key.startsWith('sb_secret_')) return true
  const payload = key.split('.')[1]
  if (!payload) return false
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role === 'service_role'
  } catch { return false }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_SUPABASE_')
  const browserKeys = [env.VITE_SUPABASE_PUBLISHABLE_KEY, env.VITE_SUPABASE_ANON_KEY]
  if (browserKeys.some(key => key && isPrivateKey(key))) {
    throw new Error('Use a Supabase publishable or legacy anon key for the frontend.')
  }
  return { plugins: [react()] }
})
