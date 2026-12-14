// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import {
  forgetAccount,
  rememberAccount,
  snapshot,
} from '@/shared/lib/offline/storage'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DraftsProvider } from '@/features/send-message'
import { useRealtime } from '@/entities/message'
import { ChatWindow } from '@/widgets/chat-window'
import type { Chat } from '@/entities/chat'

const owner = crypto.randomUUID()
const chat: Chat = {
  id: crypto.randomUUID(),
  type: 'direct',
  createdAt: '2026-01-01T00:00:00Z',
  peerId: crypto.randomUUID(),
  username: 'bob',
  displayName: 'Боб',
  preview: null,
  previewAt: null,
  previewSenderId: null,
}

function Conversation() {
  const realtime = useRealtime(owner)
  return (
    <DraftsProvider>
      <ChatWindow chat={chat} self={owner} realtime={realtime} />
    </DraftsProvider>
  )
}

it('после обрыва повторяет подключение и показывает пропущенную историю без дублей', async () => {
  const connections: Connection[] = []
  class Connection {
    onmessage?: (event: { data: string }) => void
    onclose?: () => void
    constructor() {
      connections.push(this)
    }
    close() {
      this.onclose?.()
    }
    deliver(event: unknown) {
      this.onmessage?.({ data: JSON.stringify(event) })
    }
  }
  const history = [
    {
      id: crypto.randomUUID(),
      chatId: chat.id,
      senderId: chat.peerId,
      text: 'Первое сообщение',
      createdAt: chat.createdAt,
    },
  ]
  await rememberAccount({ id: owner, username: 'alice', displayName: 'Алиса' })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const waitForSnapshot = () =>
    act(async () => {
      await snapshot(owner, '/chats/' + chat.id + '/messages')
    })
  vi.stubGlobal('WebSocket', Connection)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async (url: string) => {
    expect(url).toBe('/api/chats/' + chat.id + '/messages')
    return Response.json(history)
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  const ready = { type: 'connection:ready', userId: owner }
  try {
    await act(async () => root.render(<Conversation />))
    await act(async () => vi.advanceTimersByTime(0))
    await act(async () => connections[0].deliver(ready))
    await waitForSnapshot()
    expect(container.textContent).toContain('Первое сообщение')
    await act(async () => connections[0].close())
    expect(container.textContent).toContain('Без соединения')
    history.push({
      ...history[0],
      id: crypto.randomUUID(),
      text: 'Пропущенное сообщение',
      createdAt: '2026-01-01T00:00:01Z',
    })
    await act(async () => vi.advanceTimersByTime(499))
    expect(connections).toHaveLength(1)
    await act(async () => vi.advanceTimersByTime(1))
    await act(async () => connections[1].close())
    await act(async () => vi.advanceTimersByTime(999))
    expect(connections).toHaveLength(2)
    await act(async () => vi.advanceTimersByTime(1))
    await act(async () => connections[2].deliver(ready))
    await waitForSnapshot()
    expect(container.textContent).toContain('Подключено')
    expect(container.textContent).toContain('Пропущенное сообщение')
    await act(async () =>
      connections[2].deliver({ type: 'message:new', message: history[1] }),
    )
    await waitForSnapshot()
    expect(container.textContent?.match(/Пропущенное сообщение/g)).toHaveLength(
      1,
    )
  } finally {
    await act(async () => root.unmount())
    vi.useRealTimers()
    await forgetAccount(owner)
    vi.unstubAllGlobals()
  }
})

it('сохраняет полученное по WebSocket сообщение на экране и в снимке при сбое загрузки истории', async () => {
  await rememberAccount({ id: owner, username: 'alice', displayName: 'Алиса' })
  const path = '/chats/' + chat.id + '/messages'
  const message = {
    id: crypto.randomUUID(),
    senderId: chat.peerId,
    chatId: chat.id,
    text: 'Новое сообщение',
    createdAt: chat.createdAt,
  }
  const sockets: Socket[] = []
  class Socket {
    onmessage?: (event: { data: string }) => void
    constructor() {
      sockets.push(this)
    }
    close() {}
    deliver(value: unknown) {
      this.onmessage?.({ data: JSON.stringify(value) })
    }
  }
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () => Response.json([]))
  const container = document.createElement('div')
  const root = createRoot(container)
  const ready = { type: 'connection:ready', userId: owner }
  try {
    await act(async () => root.render(<Conversation />))
    await act(async () => {
      await vi.waitFor(() => expect(sockets).toHaveLength(1))
    })
    await act(async () => sockets[0].deliver(ready))
    await act(async () => {
      await snapshot(owner, path)
    })
    await act(async () => sockets[0].deliver({ type: 'message:new', message }))
    await act(async () => {
      expect(await snapshot(owner, path)).toEqual([message])
    })
    let fail!: (reason: Error) => void
    vi.stubGlobal(
      'fetch',
      () =>
        new Promise((_resolve, reject) => {
          fail = reject
        }),
    )
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
    })
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await act(async () => sockets[1].deliver(ready))
    let cached: unknown
    await act(async () => {
      cached = await snapshot(owner, path)
    })
    await act(async () => {
      fail(new TypeError('Нет сети'))
    })
    await act(async () => {
      await snapshot(owner, path)
    })
    expect(cached).toEqual([message])
    expect(container.textContent).toContain(message.text)
    const missed = {
      ...message,
      id: crypto.randomUUID(),
      createdAt: '2026-01-01T00:00:01Z',
      text: 'Пропуск',
    }
    const live = {
      ...message,
      id: crypto.randomUUID(),
      createdAt: '2026-01-01T00:00:02Z',
      text: 'После разрыва',
    }
    vi.stubGlobal('fetch', async () => Response.json([message, missed, live]))
    await act(async () =>
      sockets[1].deliver({ type: 'message:new', message: live }),
    )
    await act(async () => {
      expect(await snapshot(owner, path)).toEqual([message, live])
    })
    expect(container.textContent).toContain('Повторить')
    const until = performance.now() + 3500
    while (
      !container.textContent?.includes(missed.text) &&
      performance.now() < until
    )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    expect(
      Array.from(
        container.querySelectorAll('.bubble > span'),
        (el) => el.textContent,
      ),
    ).toEqual([message.text, missed.text, live.text])
    expect(await snapshot(owner, path)).toEqual([message, missed, live])
    expect(container.textContent).not.toContain('Повторить')
  } finally {
    await act(async () => root.unmount())
    await forgetAccount(owner)
    vi.unstubAllGlobals()
  }
})
