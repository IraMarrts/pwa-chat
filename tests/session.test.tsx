// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSession } from '@/app/model/useSession'
import { App } from '@/app/router/App'
import {
  forgetAccount,
  localOutbox,
  offlineSession,
  rememberAccount,
} from '@/shared/lib/offline/storage'

const account = {
  id: crypto.randomUUID(),
  username: 'alice',
  displayName: 'Алиса',
}
const pending = {
  id: crypto.randomUUID(),
  senderId: account.id,
  chatId: crypto.randomUUID(),
  text: 'В очереди',
  createdAt: new Date().toISOString(),
}
let container: HTMLDivElement, root: ReturnType<typeof createRoot>
beforeEach(async () => {
  await rememberAccount(account)
  await localOutbox(account.id, () => [pending])
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  container = document.createElement('div')
  root = createRoot(container)
  history.replaceState(null, '', '#chats')
})
afterEach(async () => {
  await act(async () => root.unmount())
  await forgetAccount(account.id)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function recordCommands() {
  const commands: unknown[] = []
  class Socket {
    static OPEN = 1
    readyState = 1
    onmessage?: (event: { data: string }) => void
    constructor() {
      queueMicrotask(() =>
        this.onmessage?.({
          data: JSON.stringify({
            type: 'connection:ready',
            userId: account.id,
          }),
        }),
      )
    }
    send(data: string) {
      commands.push(JSON.parse(data))
    }
    close() {}
  }
  vi.stubGlobal('WebSocket', Socket)
  return commands
}

async function waitForText(text: string) {
  const deadline = performance.now() + 1500
  while (
    !container.textContent?.includes(text) &&
    performance.now() < deadline
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
  expect(container.textContent).toContain(text)
}

it('сохраняет очередь при отмене выхода и удаляет её при подтверждении', async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/me') return Response.json(account)
    if (path === '/api/auth/logout') return new Response(null, { status: 204 })
    return new Response(null, { status: 503 })
  })
  history.replaceState(null, '', '#profile')
  await act(async () => root.render(<App />))
  await waitForText('Выйти')
  const logout = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent === 'Выйти',
  )!
  await act(async () => {
    logout.click()
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  })
  expect(await localOutbox(account.id)).toEqual([pending])
  await act(async () => logout.click())
  await waitForText('Вход в Web Telegram')
  await rememberAccount(account)
  expect(await localOutbox(account.id)).toEqual([])
})

it('после 401 скрывает очередь до повторной авторизации владельца', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ error: 'Войдите' }, { status: 401 }),
  )
  await act(async () => root.render(<App />))
  await waitForText('Вход в Web Telegram')
  await expect(localOutbox(account.id)).rejects.toThrow()
  await rememberAccount(account)
  expect(await localOutbox(account.id)).toEqual([pending])
})

it('при возвращении к открытой вкладке после суток офлайн закрывает доступ к чатам', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Нет сети')
  })
  await act(async () => root.render(<App />))
  await waitForText('Сообщения')
  vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitForText('Вход в Web Telegram')
})

it('не заменяет проверенную сессию повреждённым ответом /me', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ ...account, id: crypto.randomUUID(), displayName: 42 }),
  )
  await act(async () => root.render(<App />))
  await waitForText('Некорректный ответ сервера')
  expect(container.querySelector('.workspace')).toBeNull()
  expect(await localOutbox(account.id)).toEqual([pending])
})

it('закрывает чаты до проверки истёкшей сессии даже при доступной сети и некорректном /me', async () => {
  let invalid = false
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(path === '/api/me' ? (invalid ? {} : account) : []),
  )
  await act(async () => root.render(<App />))
  await waitForText('Сообщения')
  invalid = true
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(container.querySelector('.workspace')).toBeNull()
  await waitForText('Некорректный ответ сервера')
  await rememberAccount(account)
  expect(await localOutbox(account.id)).toEqual([pending])
})

it('возобновляет отправку исходного UUID после запоздалой проверки владельца при возврате сети', async () => {
  let resume!: (response: Response) => void
  const verification = new Promise<Response>((resolve) => {
    resume = resolve
  })
  vi.stubGlobal('fetch', async (path: string) => {
    if (path !== '/api/me') return Response.json([])
    if (!navigator.onLine) throw new TypeError('Нет сети')
    return verification
  })
  const commands = recordCommands()
  await act(async () => root.render(<App />))
  await waitForText('Сообщения')
  vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  await act(async () => {
    window.dispatchEvent(new Event('online'))
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  expect(commands).toEqual([])
  await act(async () => {
    resume(Response.json(account))
  })
  await waitForText('Сообщения')
  await act(async () => {
    await vi.waitFor(() =>
      expect(commands).toEqual([
        {
          type: 'message:send',
          id: pending.id,
          chatId: pending.chatId,
          text: pending.text,
        },
      ]),
    )
  })
})

it('не восстанавливает локальный аккаунт при запоздалом ответе после выхода', async () => {
  let resolve!: (response: Response) => void
  const delayed = new Promise<Response>((done) => {
    resolve = done
  })
  let checks = 0
  vi.stubGlobal('confirm', () => true)
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/me')
      return ++checks === 1 ? Response.json(account) : delayed
    if (path === '/api/auth/logout') return new Response(null, { status: 204 })
    return new Response(null, { status: 503 })
  })
  history.replaceState(null, '', '#profile')
  await act(async () => root.render(<App />))
  await waitForText('Выйти')
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  expect(checks).toBe(2)
  await act(async () =>
    Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent === 'Выйти')!
      .click(),
  )
  await waitForText('Вход в Web Telegram')
  await act(async () => {
    resolve(Response.json(account))
  })
  expect(await offlineSession()).toBeNull()
  expect(container.textContent).toContain('Вход в Web Telegram')
})

it('возвращает черновик после суточной проверки того же аккаунта', async () => {
  const chat = {
    id: pending.chatId,
    type: 'direct',
    createdAt: pending.createdAt,
    peerId: crypto.randomUUID(),
    username: 'bob',
    displayName: 'Боб',
    preview: null,
    previewAt: null,
    previewSenderId: null,
  }
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(
      path === '/api/me' ? account : path === '/api/chats' ? [chat] : [],
    ),
  )
  await act(async () => root.render(<App />))
  await waitForText('Боб')
  const composer = () =>
    container.querySelector<HTMLInputElement>('.composer input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(composer(), 'Черновик')
    composer().dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(composer().value).toBe('Черновик')
  vi.setSystemTime(Date.now() + 25 * 3600000)
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitForText('Боб')
  expect(composer().value).toBe('Черновик')
})

it('при отказе в подключении проверяет cookie и закрывает чаты после 401, сохраняя очередь', async () => {
  let valid = true
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  vi.stubGlobal('fetch', async (path: string) => {
    if (path !== '/api/me') return Response.json([])
    return valid ? Response.json(account) : new Response(null, { status: 401 })
  })
  let disconnect!: () => void
  class Socket {
    onclose?: () => void
    constructor() {
      disconnect = () => this.onclose?.()
    }
    close() {}
  }
  vi.stubGlobal('WebSocket', Socket)
  await act(async () => root.render(<App />))
  await waitForText('Сообщения')
  await act(async () => {
    await vi.waitFor(() => expect(disconnect).toBeTypeOf('function'))
  })
  valid = false
  await act(async () => disconnect())
  await waitForText('Вход в Web Telegram')
  await rememberAccount(account)
  expect(await localOutbox(account.id)).toEqual([pending])
})

it.each(['выход', 'смена владельца', '401'])(
  'не применяет отложенный PATCH после события «%s»',
  async (event) => {
    const other = { ...account, id: crypto.randomUUID(), username: 'bob' }
    let resolve!: (response: Response) => void
    const delayed = new Promise<Response>((done) => {
      resolve = done
    })
    let signal: AbortSignal | null | undefined
    vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
      if (options.method === 'PATCH') {
        signal = options.signal
        return delayed
      }
      if (path === '/api/auth/logout')
        return new Response(null, { status: 204 })
      return Response.json(account)
    })
    let model!: ReturnType<typeof useSession>
    function Session() {
      model = useSession()
      return <span>{model.account?.username ?? 'Вход'}</span>
    }
    await act(async () => root.render(<Session />))
    await waitForText('alice')
    const save = model
      .save({ displayName: 'Новое имя', avatar: null })
      .catch(() => {})
    await act(async () => {
      if (event === 'выход') await model.signOut(() => true)
      else if (event === 'смена владельца') await model.acceptAccount(other)
      else window.dispatchEvent(new Event('session-expired'))
    })
    await act(async () => {
      resolve(Response.json({ ...account, displayName: 'Новое имя' }))
      await save
    })
    const expected = event === 'смена владельца' ? other.id : undefined
    expect(model.account?.id).toBe(expected)
    expect((await offlineSession())?.account.id).toBe(expected)
    expect(signal?.aborted).toBe(true)
  },
)

it.each(['pageshow', 'visibilitychange', 'кнопка'])(
  'повторно проверяет сессию без online через %s и останавливается после 401',
  async (trigger) => {
    vi.setSystemTime(Date.now() + 25 * 3600000)
    let calls = 0
    vi.stubGlobal('fetch', async (path: string) => {
      if (path !== '/api/me') return Response.json([])
      calls++
      if (calls === 1) throw new TypeError('Нет сети')
      return new Response(null, { status: 401 })
    })
    await act(async () => root.render(<App />))
    await waitForText('Вход в Web Telegram')
    const retry = () =>
      container.querySelector<HTMLButtonElement>('.pwa-status button')
    expect(retry()).toBeTruthy()
    await act(async () => {
      if (trigger === 'кнопка') retry()!.click()
      else if (trigger === 'pageshow')
        window.dispatchEvent(new Event('pageshow'))
      else document.dispatchEvent(new Event('visibilitychange'))
    })
    const deadline = performance.now() + 1500
    while (retry() && performance.now() < deadline) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
    }
    expect(calls).toBe(2)
    expect(retry()).toBeNull()
    await act(async () => {
      window.dispatchEvent(new Event('pageshow'))
    })
    expect(calls).toBe(2)
    expect(container.querySelector('.workspace')).toBeNull()
    await rememberAccount(account)
    expect(await localOutbox(account.id)).toEqual([pending])
  },
)

it('ручная проверка без online возобновляет отправку из действующего офлайн-профиля', async () => {
  let online = false
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.stubGlobal('fetch', async (path: string) => {
    if (!online) throw new TypeError('Нет сети')
    return Response.json(path === '/api/me' ? account : [])
  })
  const commands = recordCommands()
  await act(async () => root.render(<App />))
  await waitForText('Сообщения')
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  expect(commands).toEqual([])
  online = true
  await act(async () => {
    container.querySelector<HTMLButtonElement>('.pwa-status button')!.click()
  })
  await act(async () => {
    await vi.waitFor(() =>
      expect(commands).toEqual([expect.objectContaining({ id: pending.id })]),
    )
  })
})
