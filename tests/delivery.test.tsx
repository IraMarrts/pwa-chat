// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import {
  useRealtime,
  hasPendingMessages,
  type Realtime,
} from '@/entities/message'
import { rememberAccount } from '@/shared/lib/offline/storage'

const owner = crypto.randomUUID()
const chatId = crypto.randomUUID()
let current: Realtime
const received: unknown[] = []
function Subscriber() {
  current = useRealtime(owner)
  const { subscribe } = current
  useEffect(() => subscribe((message) => received.push(message)), [subscribe])
  return null
}

it('проверяет кадры до изменения состояния и снимает команду только по согласованному ACK', async () => {
  await rememberAccount({ id: owner, username: 'alice', displayName: 'Алиса' })
  const commands: string[] = []
  async function waitForState(check: () => boolean) {
    const deadline = performance.now() + 1500
    while (!check() && performance.now() < deadline) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
    }
  }
  const sockets: Socket[] = []
  class Socket {
    static OPEN = 1
    readyState = 1
    onmessage?: (event: { data: unknown }) => void
    constructor() {
      sockets.push(this)
    }
    send(data: string) {
      commands.push(data)
    }
    close() {}
    deliver(value: unknown) {
      this.onmessage?.({ data: JSON.stringify(value) })
    }
  }
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Subscriber />))
    await act(async () => {
      await vi.waitFor(() => expect(sockets).toHaveLength(1))
    })
    const [socket] = sockets
    const typing = { type: 'chat:typing', chatId, active: true }
    await act(async () => {
      socket.deliver(typing)
      socket.deliver({ type: 'connection:ready', userId: 1 })
    })
    expect(current.ready).toBe(false)
    expect(current.typingChats.size).toBe(0)
    await act(async () => {
      socket.deliver({ type: 'connection:ready', userId: owner })
      socket.onmessage?.({ data: '{' })
      socket.onmessage?.({ data: new ArrayBuffer(1) })
      socket.deliver({ type: 'unknown' })
      socket.deliver({ type: 'message:new', message: { id: 123 } })
      socket.deliver({ ...typing, active: 'false' })
    })
    expect(current.ready).toBe(true)
    expect(received).toEqual([])
    expect(current.changes).toBe(0)
    expect(current.typingChats.size).toBe(0)
    await act(async () => {
      socket.deliver(typing)
      await current.send(chatId, '  Привет  ')
      await vi.waitFor(() => expect(commands).toHaveLength(1))
    })
    expect(current.typingChats.has(chatId)).toBe(true)
    const item = current.outbox[0]
    expect(JSON.parse(commands[0])).toEqual({
      type: 'message:send',
      id: item.id,
      chatId,
      text: 'Привет',
    })
    const ack = { type: 'message:ack', id: item.id, message: item }
    await act(async () => {
      for (const field of [
        { id: crypto.randomUUID() },
        { senderId: crypto.randomUUID() },
        { chatId: crypto.randomUUID() },
        { text: 'Другая команда' },
        { createdAt: 'вчера' },
      ])
        socket.deliver({ ...ack, message: { ...item, ...field } })
      socket.deliver({ ...ack, id: crypto.randomUUID() })
      socket.deliver({ type: 'message:error', id: item.id, reason: 42 })
      expect(await hasPendingMessages(owner)).toBe(true)
    })
    expect(received).toEqual([])
    expect(current.outbox).toEqual([item])
    await act(async () => {
      socket.deliver({
        type: 'protocol:error',
        reason: 'Некорректное сообщение',
      })
    })
    expect(current.queueError).toBe('Некорректное сообщение')
    expect(current.outbox).toEqual([item])
    await act(async () => {
      socket.deliver({ type: 'message:error', id: item.id, reason: 'Сбой' })
    })
    await waitForState(() => current.outbox[0]?.error === 'Сбой')
    expect(current.outbox[0].error).toBe('Сбой')
    await act(async () => {
      await current.retryMessage(item.id)
      await vi.waitFor(() => expect(commands).toHaveLength(2))
    })
    expect(commands[1]).toBe(commands[0])
    await act(async () => {
      socket.deliver(ack)
    })
    await waitForState(() => current.outbox.length === 0)
    expect(await hasPendingMessages(owner)).toBe(false)
    expect(received).toEqual([item])
    expect(current.outbox).toEqual([])
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
