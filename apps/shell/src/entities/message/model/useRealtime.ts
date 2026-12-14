import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReadUpdate } from '@contracts/realtime'
import { openChannel } from '@/entities/message/api/channel'
import type { ServerEvent } from '@/entities/message/api/protocol'
import type {
  OutgoingRecord,
  StoredMessage,
} from '@/entities/message/model/message'
import {
  readQueue,
  confirmOutgoing,
  enqueue,
  matchesCommand,
  setDeliveryError,
} from '@/entities/message/model/outbox'

const queueKey = 'messenger-outbox-change'

export type Realtime = ReturnType<typeof useRealtime>

/** Синхронизирует очередь аккаунта с подтверждениями и событиями открытого канала. */
export function useRealtime(owner: string) {
  const [outbox, setOutbox] = useState<OutgoingRecord[]>([])
  const [queueError, setQueueError] = useState('')
  const [ready, setReady] = useState(false)
  const [sync, setSync] = useState(0)
  const [changes, setChanges] = useState(0)
  // Подписчики сохраняют только данные открытой ленты и последнее превью чата.
  const listeners = useRef(new Set<(message: StoredMessage) => void>())
  const subscribe = useCallback((receive: (message: StoredMessage) => void) => {
    listeners.current.add(receive)
    return () => {
      listeners.current.delete(receive)
    }
  }, [])
  const readListeners = useRef(new Set<(event: ReadUpdate) => void>())
  const subscribeRead = useCallback((receive: (event: ReadUpdate) => void) => {
    readListeners.current.add(receive)
    return () => {
      readListeners.current.delete(receive)
    }
  }, [])
  const markRead = useCallback((chatId: string, messageId: string) => {
    channel.current?.send({ type: 'chat:read', chatId, messageId })
  }, [])
  const [typingChats, setTypingChats] = useState<ReadonlySet<string>>(new Set())
  const channel = useRef<ReturnType<typeof openChannel> | null>(null)
  const setTyping = useCallback((chatId: string, active: boolean) => {
    channel.current?.send({ type: 'chat:typing', chatId, active })
  }, [])
  const reloadQueue = useRef<() => void>(() => {})
  const announce = useCallback(() => {
    reloadQueue.current()
    try {
      localStorage.setItem(queueKey, crypto.randomUUID())
    } catch {
      /* Синхронизация этой вкладки продолжает работать. */
    }
  }, [])
  async function send(chatId: string, text: string) {
    await enqueue(owner, chatId, text)
    announce()
  }
  async function retryMessage(id: string) {
    try {
      const command = outbox.find((row) => row.id === id)
      if (!command) return
      await setDeliveryError(owner, command)
      announce()
    } catch {
      setQueueError('Не удалось обновить очередь сообщений.')
    }
  }
  useEffect(() => {
    function publish(message: StoredMessage) {
      for (const listener of listeners.current) listener(message)
    }
    let active = true,
      connected = false,
      readVersion = 0
    let inFlight: OutgoingRecord | undefined
    let ackTimeout: ReturnType<typeof setTimeout>
    /** В одной вкладке ждём подтверждения только для одной команды. */
    async function flush() {
      const version = ++readVersion
      try {
        const { records, skipped } = await readQueue(owner)
        if (!active || version !== readVersion) return
        setOutbox(records)
        setQueueError(
          skipped
            ? 'Часть сохранённых сообщений не прошла проверку и осталась на устройстве.'
            : '',
        )
        if (!connected || inFlight) return
        const next = records.find((row) => !row.error)
        if (!next) return
        const { id, chatId, text } = next
        if (!transport.send({ type: 'message:send', id, chatId, text })) return
        inFlight = next
        ackTimeout = setTimeout(transport.reconnect, 15000)
      } catch {
        if (active && version === readVersion)
          setQueueError('Не удалось прочитать локальную очередь сообщений.')
      }
    }
    async function settle(
      event: Extract<ServerEvent, { type: 'message:ack' | 'message:error' }>,
    ) {
      const command = inFlight
      if (!command || command.id !== event.id) return
      if (
        event.type === 'message:ack' &&
        !matchesCommand(command, event.message)
      )
        return
      clearTimeout(ackTimeout)
      try {
        if (event.type === 'message:ack') {
          await confirmOutgoing(owner, event.message)
          if (active && inFlight === command) publish(event.message)
        } else await setDeliveryError(owner, command, event.reason)
        if (inFlight === command) inFlight = undefined
        if (active) announce()
      } catch {
        if (active && inFlight === command) {
          setQueueError(
            'Не удалось сохранить подтверждение. Повторим после подключения.',
          )
          transport.reconnect()
        }
      }
    }
    function onEvent(event: ServerEvent) {
      switch (event.type) {
        case 'connection:ready':
          if (event.userId !== owner) {
            transport.dispose()
            window.location.reload()
            return
          }
          connected = true
          setReady(true)
          setSync((n) => n + 1)
          void flush()
          break
        case 'protocol:error':
          setQueueError(event.reason)
          break
        case 'chat:typing':
          setTypingChats((previous) => {
            const next = new Set(previous)
            if (event.active) next.add(event.chatId)
            else next.delete(event.chatId)
            return next
          })
          break
        case 'chat:inbox':
        case 'chat:read':
          for (const listener of readListeners.current) listener(event)
          break
        case 'message:new':
          publish(event.message)
          break
        case 'chats:changed':
          setChanges((n) => n + 1)
          break
        case 'message:ack':
        case 'message:error':
          void settle(event)
      }
    }
    const transport = openChannel({
      onEvent,
      onDisconnect() {
        clearTimeout(ackTimeout)
        inFlight = undefined
        connected = false
        if (active) {
          setTypingChats(new Set())
          setReady(false)
        }
      },
    })
    channel.current = transport
    const otherTab = (event: StorageEvent) => {
      if (event.key === queueKey) void flush()
    }
    window.addEventListener('storage', otherTab)
    reloadQueue.current = () => void flush()
    void flush()
    return () => {
      active = false
      channel.current = null
      transport.dispose()
      window.removeEventListener('storage', otherTab)
      reloadQueue.current = () => {}
    }
  }, [owner, announce])
  return {
    ready,
    typingChats,
    setTyping,
    sync,
    changes,
    subscribe,
    subscribeRead,
    markRead,
    send,
    outbox,
    retryMessage,
    queueError,
  }
}
