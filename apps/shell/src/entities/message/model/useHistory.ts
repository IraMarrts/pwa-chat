import { useEffect, useRef, useState } from 'react'
import { fetchHistory } from '@/entities/message/api/history'
import {
  historySchema,
  type StoredMessage,
} from '@/entities/message/model/message'
import {
  compareMessages,
  mergeMessages,
  mergeSnapshot,
  historyPath,
  historyRetention,
  snapshotSize,
} from '@/entities/message/model/history'
import type { Realtime } from '@/entities/message/model/useRealtime'
import { snapshot, updateSnapshot } from '@/shared/lib/offline/storage'
import { ApiError } from '@/shared/api/client'
import { errorText } from '@/shared/lib/errorText'

/** Между подключениями может накопиться больше одной страницы.
 * Доходим до последней сверенной позиции, даже если в канал уже пришло новое сообщение. */
async function catchUp(
  chatId: string,
  signal: AbortSignal,
  anchor: StoredMessage | null | undefined,
) {
  let page = await fetchHistory(chatId, signal)
  const newest = page.messages.at(-1) ?? null
  const messages = [...page.messages]
  while (
    page.more &&
    anchor !== undefined &&
    (!anchor || compareMessages(page.messages[0], anchor) > 0)
  ) {
    page = await fetchHistory(chatId, signal, page.messages[0])
    messages.push(...page.messages)
  }
  return { messages, more: page.more, newest }
}

// Завершаем запись до отображения. Если хранилище недоступно, сеть продолжает работать.
function persist(owner: string, chatId: string, messages: StoredMessage[]) {
  return updateSnapshot(
    owner,
    historyPath(chatId),
    (data) => mergeSnapshot(chatId, data, messages),
    historyRetention,
  ).catch(() => {})
}

// ChatWindow создаёт отдельную модель на каждый chatId и аккаунт.
export function useHistory(
  owner: string,
  chatId: string,
  { sync, subscribe, ready }: Realtime,
) {
  const [messages, setMessages] = useState<StoredMessage[]>([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(true)
  // Подтверждение относится к конкретному подключению. Первый рендер
  // после connection:ready уже должен блокировать отметки прочтения.
  const [confirmed, setConfirmed] = useState<number>()
  const synchronized = confirmed === sync
  const [failures, setFailures] = useState(0)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const anchor = useRef<StoredMessage | null | undefined>(undefined)
  const earlier = useRef<AbortController | null>(null)
  useEffect(() => {
    let active = true
    const unsubscribe = subscribe(async (message) => {
      if (message.chatId !== chatId) return
      await persist(owner, chatId, [message])
      if (!active) return
      setMessages((previous) => {
        const last = previous.at(-1)
        if (!last || compareMessages(last, message) < 0)
          return [...previous, message]
        if (last.id === message.id) return previous
        return mergeMessages(chatId, previous, [message])
      })
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [owner, chatId, subscribe])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setBusy(true)
    setConfirmed(undefined)
    setError('')
    async function refresh() {
      try {
        const previous = anchor.current
        const batch = await catchUp(chatId, signal, previous)
        if (signal.aborted) return
        await persist(owner, chatId, batch.messages)
        if (signal.aborted) return
        anchor.current = batch.newest
        if (previous === undefined || !batch.more) setMore(batch.more)
        setMessages((current) => mergeMessages(chatId, current, batch.messages))
        setConfirmed(sync)
        setFailures(0)
      } catch (e) {
        if (signal.aborted) return
        const transient =
          e instanceof TypeError ||
          (e instanceof ApiError &&
            (e.status >= 500 || e.status === 408 || e.status === 429))
        if (!transient) {
          setFailures(0)
          setError(errorText(e))
          return
        }
        const cached = historySchema(chatId).safeParse(
          await snapshot(owner, historyPath(chatId)).catch(() => undefined),
        )
        if (signal.aborted) return
        setFailures((n) => n + 1)
        if (cached.success) {
          if (anchor.current === undefined) {
            // ACK может дописать хвост, пока чат закрыт. После офлайн-старта
            // перекрываем весь снимок, затем продвигаем курсор только через REST.
            anchor.current = cached.data[0] ?? null
            setMore(cached.data.length === snapshotSize)
          }
          setMessages((current) => mergeMessages(chatId, cached.data, current))
        } else if (anchor.current === undefined)
          setError('История этого чата ещё не сохранена на устройстве.')
      } finally {
        if (!signal.aborted) setBusy(false)
      }
    }
    void refresh()
    return () => {
      controller.abort()
      earlier.current?.abort()
      earlier.current = null
    }
  }, [owner, chatId, sync, attempt])

  useEffect(() => {
    if (!ready || busy || !failures) return
    const delay = Math.min(15000, 1000 * 2 ** Math.min(failures - 1, 4))
    const timer = setTimeout(() => setAttempt((n) => n + 1), delay)
    return () => clearTimeout(timer)
  }, [failures, ready, busy, sync, attempt])

  async function loadEarlier() {
    if (!more || busy || earlier.current || !messages.length) return
    const controller = new AbortController()
    earlier.current = controller
    setBusy(true)
    setError('')
    try {
      const batch = await fetchHistory(chatId, controller.signal, messages[0])
      if (controller.signal.aborted) return
      setMessages((current) => mergeMessages(chatId, current, batch.messages))
      setMore(batch.more)
    } catch (e) {
      if (!controller.signal.aborted) setError(errorText(e))
    } finally {
      if (!controller.signal.aborted) {
        earlier.current = null
        setBusy(false)
      }
    }
  }
  return {
    messages,
    more: more && synchronized,
    busy,
    synchronized,
    recovering: ready && failures > 0,
    error,
    loadEarlier,
    retry: () => setAttempt((n) => n + 1),
  }
}
