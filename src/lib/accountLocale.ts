import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { isLocale, useLocale, type Locale } from './i18n'

const guestLocaleKey = 'roadmap-abroad-guest-locale'

export function useAccountLocale() {
  const { locale, setLocale } = useLocale()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [syncFailed, setSyncFailed] = useState(false)
  const activeUser = useRef<string | null>(null)
  const currentLocale = useRef(locale)
  const latestRequest = useRef(0)
  const queue = useRef(Promise.resolve())

  const applyLocale = useCallback((value: Locale) => {
    currentLocale.current = value
    setLocale(value)
  }, [setLocale])

  const saveAccountLocale = useCallback((userId: string, value: Locale) => {
    const client = supabase
    if (!client) return
    const request = ++latestRequest.current
    setSyncFailed(false)

    // Auth callbacks must return before invoking auth methods. Serialize writes so that
    // rapid changes cannot leave the profile with an older choice.
    queue.current = queue.current.then(async () => {
      if (activeUser.current !== userId || latestRequest.current !== request) return
      let failed = false
      try {
        const { error } = await client.auth.updateUser({ data: { locale: value } })
        failed = Boolean(error)
      } catch {
        failed = true
      }
      if (activeUser.current === userId && latestRequest.current === request) {
        setSyncFailed(failed)
      }
    })
  }, [])

  useEffect(() => {
    if (!supabase) return
    let followUp: number | undefined
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user
      const userId = user?.id ?? null
      setUser(user ?? null)
      setLoading(false)
      if (activeUser.current === userId) return

      activeUser.current = userId
      ++latestRequest.current
      window.clearTimeout(followUp)
      setSyncFailed(false)
      if (!user) return

      const profileLocale: unknown = user.user_metadata.locale
      const guestLocale = localStorage.getItem(guestLocaleKey)
      localStorage.removeItem(guestLocaleKey)
      if (isLocale(guestLocale)) applyLocale(guestLocale)
      else if (isLocale(profileLocale)) applyLocale(profileLocale)

      const value = currentLocale.current
      if (profileLocale !== value) {
        const request = latestRequest.current
        followUp = window.setTimeout(() => {
          if (activeUser.current === user.id && latestRequest.current === request) {
            saveAccountLocale(user.id, value)
          }
        }, 0)
      }
    })

    return () => {
      listener.subscription.unsubscribe()
      window.clearTimeout(followUp)
      activeUser.current = null
      ++latestRequest.current
    }
  }, [applyLocale, saveAccountLocale])

  function selectLocale(value: Locale) {
    applyLocale(value)
    if (activeUser.current) saveAccountLocale(activeUser.current, value)
    else localStorage.setItem(guestLocaleKey, value)
  }

  return { user, loading, selectLocale, syncFailed }
}
