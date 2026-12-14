import { useEffect, useRef, useState } from 'react'
import {
  forgetAccount,
  offlineSession,
  rememberAccount,
  updateStoredAccount,
} from '@/shared/lib/offline/storage'
import { deadlineValid } from '@/shared/model/session'
import { ApiError } from '@/shared/api/client'
import { errorText } from '@/shared/lib/errorText'
import {
  getAccount,
  logout,
  updateAccount,
  type Account,
} from '@/entities/user'
import { hasPendingMessages } from '@/entities/message'
import type { ProfileSettings } from '@contracts/profile'

export function useSession() {
  const verification = useRef<AbortController | null>(null)
  const saving = useRef<AbortController | null>(null)
  const [notice, setNotice] = useState('')
  const [draftOwner, setDraftOwner] = useState<string>()
  const [failures, setFailures] = useState(0)
  const [expiresAt, setExpiresAt] = useState<number>()
  const [account, setAccount] = useState<Account | null>(),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  useEffect(() => () => saving.current?.abort(), [account?.id])
  useEffect(() => {
    const expired = () => account && expiresAt && !deadlineValid(expiresAt)
    const refresh = () => {
      if (expired()) {
        // Закрываем диалог и канал до записи новой сессии, даже если сеть уже доступна.
        setError('')
        setDraftOwner(account?.id)
        setAccount(undefined)
      }
      setAttempt((n) => n + 1)
    }
    const checkSocketSession = () => {
      if (!verification.current) refresh()
    }
    window.addEventListener('online', refresh)
    window.addEventListener('session-recheck', checkSocketSession)
    const recheck = () => {
      if (expired() || (failures && !document.hidden && !verification.current))
        refresh()
    }
    const timer =
      account && expiresAt
        ? setTimeout(recheck, Math.max(0, expiresAt - Date.now()))
        : undefined
    // После офлайн-перезапуска браузер может не прислать online.
    const retryTimer = failures
      ? setTimeout(
          recheck,
          Math.min(30000, 5000 * 2 ** Math.min(failures - 1, 3)),
        )
      : undefined
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('pageshow', recheck)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('session-recheck', checkSocketSession)
      window.removeEventListener('focus', recheck)
      clearTimeout(retryTimer)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('pageshow', recheck)
    }
  }, [account, expiresAt, failures])
  useEffect(() => {
    const cancel = new AbortController()
    verification.current = cancel
    async function verify() {
      try {
        const user = await getAccount(cancel.signal)
        if (cancel.signal.aborted) return
        const deadline = await rememberAccount(user, cancel.signal).catch(
          () => undefined,
        )
        if (!cancel.signal.aborted) {
          if (failures && account?.id === user.id)
            window.dispatchEvent(new Event('session-restored'))
          setError('')
          setFailures(0)
          setExpiresAt(deadline)
          setAccount(user)
        }
      } catch (e) {
        if (cancel.signal.aborted) return
        if (e instanceof ApiError && e.status === 401) {
          saving.current?.abort()
          await rememberAccount(null, cancel.signal).catch(() => {})
          if (!cancel.signal.aborted) {
            setFailures(0)
            setAccount(null)
          }
        } else if (
          e instanceof TypeError ||
          (e instanceof ApiError && e.status >= 500)
        ) {
          const cached = await offlineSession().catch(() => null)
          if (!cancel.signal.aborted) {
            setFailures((n) => n + 1)
            setExpiresAt(cached?.expiresAt)
            setAccount(cached?.account ?? null)
            setError('')
          }
        } else {
          setFailures(0)
          setError(errorText(e))
        }
      }
    }
    void verify().finally(() => {
      if (verification.current === cancel) verification.current = null
    })
    const expired = () => {
      cancel.abort()
      saving.current?.abort()
      setFailures(0)
      setAccount(null)
      void rememberAccount(null).catch(() => {})
    }
    const refresh = () => setAttempt((n) => n + 1)
    const otherTab = (e: StorageEvent) => {
      if (e.key === 'messenger-session') {
        cancel.abort()
        saving.current?.abort()
        setAccount(undefined)
        refresh()
      }
    }
    window.addEventListener('storage', otherTab)
    window.addEventListener('session-expired', expired)
    return () => {
      cancel.abort()
      window.removeEventListener('storage', otherTab)
      window.removeEventListener('session-expired', expired)
    }
  }, [attempt])
  async function acceptAccount(user: Account | null) {
    verification.current?.abort()
    saving.current?.abort()
    setFailures(0)
    if (!user && account) {
      await forgetAccount(account.id).catch(() => {
        setNotice('Сессия завершена. Не удалось очистить данные на устройстве.')
      })
      setExpiresAt(undefined)
    } else {
      setNotice('')
      setExpiresAt(await rememberAccount(user).catch(() => undefined))
    }
    if (account?.id !== user?.id) {
      try {
        localStorage.setItem('messenger-session', crypto.randomUUID())
      } catch {
        /* Хранилище может быть отключено в браузере. */
      }
    }
    setAccount(user)
  }

  function retry() {
    setError('')
    setAttempt((n) => n + 1)
  }
  async function save(settings: ProfileSettings) {
    if (!account) return
    saving.current?.abort()
    const controller = new AbortController()
    saving.current = controller
    const { signal } = controller
    try {
      const updated = await updateAccount(settings, signal)
      if (signal.aborted) return
      if (updated.id !== account.id)
        throw new Error('Аккаунт изменился. Откройте профиль заново.')
      verification.current?.abort()
      await updateStoredAccount(updated, signal).catch(() => {})
      if (!signal.aborted) {
        setFailures(0)
        setAccount((current) =>
          current?.id === updated.id ? updated : current,
        )
      }
    } finally {
      if (saving.current === controller) saving.current = null
    }
  }
  async function signOut(confirmExit: (warning: string) => boolean) {
    if (!account) return false
    const pending = await hasPendingMessages(account.id).catch(() => null)
    if (pending !== false) {
      const warning = pending
        ? 'При выходе неотправленные сообщения будут удалены.'
        : 'Не удалось проверить очередь. При выходе можно потерять неотправленные сообщения.'
      if (!confirmExit(warning + ' Выйти из аккаунта?')) return false
    }
    saving.current?.abort()
    await logout()
    await acceptAccount(null)
    return true
  }
  return {
    account,
    draftOwner,
    unavailable: failures > 0,
    error,
    notice,
    retry,
    acceptAccount,
    save,
    signOut,
  }
}
