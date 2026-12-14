// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Chat } from '@/entities/chat'
import { DraftsProvider } from '@/features/send-message'
import { useRealtime } from '@/entities/message'
import { ChatsPage } from '@/pages/chats'

const bob = crypto.randomUUID(),
  carol = crypto.randomUUID()
function chat(name: string): Chat {
  return {
    id: name === 'bob' ? bob : carol,
    username: name,
    displayName: name,
    peerId: crypto.randomUUID(),
    type: 'direct',
    createdAt: '2026-01-01T00:00:00Z',
    preview: null,
    previewAt: null,
    previewSenderId: null,
  }
}
function Page({ id, revision }: { id?: string; revision: number }) {
  const realtime = useRealtime('alice')
  return (
    <DraftsProvider>
      <ChatsPage
        self="alice"
        id={id}
        realtime={{ ...realtime, changes: revision }}
      />
    </DraftsProvider>
  )
}
let container: HTMLDivElement,
  root: ReturnType<typeof createRoot>,
  chats: Chat[]
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(path === '/api/chats' ? chats : []),
  )
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  chats = [chat('bob'), chat('carol')]
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const show = (id?: string, revision = 0) =>
  act(async () => root.render(<Page id={id} revision={revision} />))
const input = () =>
  container.querySelector<HTMLInputElement>('[aria-label="Сообщение"]')!
async function write(text: string) {
  input().focus()
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('сохраняет получателя, фокус и текст при изменении порядка списка на #chats', async () => {
  await show()
  await write('Только Бобу')
  chats.reverse()
  await show(undefined, 1)
  expect(container.querySelector('.chat-row strong')?.textContent).toBe('carol')
  expect(container.querySelector('main h2')?.textContent).toBe('bob')
  expect(document.activeElement).toBe(input())
  expect(input().value).toBe('Только Бобу')
})

it('при неизвестном ID сообщает о недоступном чате и исключает отправку другому адресату', async () => {
  await show('unknown')
  expect(container.textContent).toContain('Чат недоступен')
  expect(input()).toBeNull()
})

it('восстанавливает отдельные черновики при переходах и запоминает очистку', async () => {
  await show(bob)
  await write('Бобу')
  await show(carol)
  expect(input().value).toBe('')
  await write('Кэрол')
  await show(bob)
  expect(input().value).toBe('Бобу')
  await write('')
  await show(carol)
  expect(input().value).toBe('Кэрол')
  await show(bob)
  expect(input().value).toBe('')
})

it('отклоняет ответ с сообщениями другого чата', async () => {
  const unrelated = {
    id: crypto.randomUUID(),
    senderId: chats[1].peerId,
    chatId: carol,
    createdAt: '2026-01-01T00:00:00Z',
    text: 'Чужая переписка',
  }
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(path === '/api/chats' ? chats : [unrelated]),
  )
  await show(bob)
  expect(container.querySelector('[role=alert]')?.textContent).toBe(
    'Некорректный ответ сервера',
  )
  expect(container.textContent).not.toContain(unrelated.text)
})

it('не показывает частично повреждённый список и восстанавливается после повтора', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json([chats[0], { ...chats[1], previewAt: 'не дата' }]),
  )
  await show()
  expect(container.querySelectorAll('.chat-row')).toHaveLength(0)
  expect(container.textContent).toContain('Некорректный ответ сервера')
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(path === '/api/chats' ? chats : []),
  )
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role=alert] button')!.click(),
  )
  expect(container.querySelectorAll('.chat-row')).toHaveLength(2)
})

it.each([255, 256, 257])(
  'ограничивает общий поиск при вводе %i символов',
  async (length) => {
    const requests: string[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      if (path.startsWith('/api/chats?'))
        requests.push(new URL(path, location.href).searchParams.get('q')!)
      return Response.json(path === '/api/chats' ? chats : [])
    })
    await show()
    const search = container.querySelector<HTMLInputElement>(
      '.list-panel input[type=search]',
    )!
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(search, 'я'.repeat(length))
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(search.maxLength).toBe(256)
    expect(requests).toEqual(['я'.repeat(Math.min(256, length))])
  },
)
