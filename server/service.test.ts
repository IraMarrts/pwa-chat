import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer as tcpServer, type AddressInfo } from 'node:net'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { openDatabase } from './db'
import { markRead } from './inbox'
import { createService } from './service'

let folder: string,
  db: Awaited<ReturnType<typeof openDatabase>>,
  server: ReturnType<typeof createService>,
  base: string,
  port: number
async function start() {
  db = await openDatabase('', folder, port)
  server = createService(db.pool)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
}
async function stop() {
  server.closeAllConnections()
  await new Promise<void>((done) => server.close(() => done()))
  await db.close()
}
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'chat-test-'))
  const probe = tcpServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  port = (probe.address() as AddressInfo).port
  await new Promise<void>((done) => probe.close(() => done()))
  await start()
}, 60000)
afterAll(async () => {
  if (server) await stop()
  if (folder) await rm(folder, { recursive: true, force: true })
}, 30000)
function request(path: string, method = 'GET', body?: unknown, cookie = '') {
  return fetch(base + path, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
}
function cookieOf(r: Response) {
  return r.headers.getSetCookie()[0].split(';')[0]
}
it('сохраняет приватный диалог и сессию после перезапуска PostgreSQL', async () => {
  expect((await request('/chats')).status).toBe(401)
  const register = (username: string, password = 'integration-password') =>
    request('/auth/register', 'POST', {
      username,
      displayName: username,
      password,
    })
  expect((await register('bad', 'x')).status).toBe(400)
  const [alice, bob, carol] = await Promise.all(
    ['alice', 'bob', 'carol'].map((name) => register(name)),
  )
  expect([alice.status, bob.status, carol.status]).toEqual([201, 201, 201])
  expect((await register('ALICE')).status).toBe(409)
  const a = cookieOf(alice),
    b = cookieOf(bob),
    c = cookieOf(carol)
  expect(await (await request('/chats', 'GET', undefined, a)).json()).toEqual(
    [],
  )
  for (const size of [255, 256, 257]) {
    expect(
      (await request('/chats?q=' + 'a'.repeat(size), 'GET', undefined, a))
        .status,
    ).toBe(size <= 256 ? 200 : 400)
  }
  const { rows } = await db.pool.query('SELECT password_hash FROM users')
  expect(
    rows.every((row) => row.password_hash !== 'integration-password'),
  ).toBe(true)
  const create = (cookie: string, username: string) =>
    request('/chats', 'POST', { username }, cookie).then((r) => r.json())
  const [first, second] = await Promise.all([
    create(a, 'bob'),
    create(b, 'alice'),
  ])
  expect(first.id).toBeTruthy()
  expect(second.id).toBe(first.id)
  const path = '/chats/' + first.id + '/messages'
  expect((await request(path, 'GET', undefined, c)).status).toBe(404)
  expect((await request(path, 'POST', { text: 'private' }, c)).status).toBe(404)
  expect((await request(path, 'POST', { text: ' ' }, a)).status).toBe(400)
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/events', {
    headers: { cookie: b },
  })
  await once(socket, 'message')
  try {
    const event = once(socket, 'message')
    expect((await request(path, 'POST', { text: 'Привет' }, a)).status).toBe(
      201,
    )
    expect(JSON.parse(String((await event)[0]))).toMatchObject({
      type: 'message:new',
      message: { text: 'Привет' },
    })
  } finally {
    socket.close()
    await once(socket, 'close')
  }
  const openSocket = async (cookie: string) => {
    const client = new WebSocket(base.replace('http:', 'ws:') + '/events', {
      headers: { cookie },
    })
    expect(JSON.parse(String((await once(client, 'message'))[0])).type).toBe(
      'connection:ready',
    )
    return client
  }
  const sender = await openSocket(a)
  const recipient = await openSocket(b)
  const stranger = await openSocket(c)
  const command = {
    type: 'message:send',
    id: crypto.randomUUID(),
    chatId: first.id,
    text: 'Через WebSocket',
  }
  const waitFor = (client: WebSocket, type: string) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const listen = (data: Buffer) => {
        const event = JSON.parse(data.toString())
        if (event.type === type) {
          client.off('message', listen)
          resolve(event)
        }
      }
      client.on('message', listen)
    })
  try {
    // Ошибка без UUID не должна завершить ни одну отправку.
    for (const id of [undefined, 'not-a-uuid']) {
      const badFrame = once(sender, 'message')
      sender.send(JSON.stringify({ ...command, id }))
      expect(JSON.parse(String((await badFrame)[0]))).toEqual({
        type: 'protocol:error',
        reason: 'Некорректное сообщение',
      })
    }
    const invalid = once(sender, 'message')
    sender.send(JSON.stringify({ ...command, text: '' }))
    expect(JSON.parse(String((await invalid)[0]))).toEqual({
      type: 'message:error',
      id: command.id,
      reason: 'Некорректное сообщение',
    })
    const delivered = waitFor(recipient, 'message:new'),
      ack = waitFor(sender, 'message:ack')
    sender.send(JSON.stringify(command))
    const receipt = await ack
    expect(await delivered).toMatchObject({
      message: {
        id: command.id,
        text: command.text,
        createdAt: expect.any(String),
      },
    })
    const again = waitFor(sender, 'message:ack')
    sender.send(JSON.stringify(command))
    expect(await again).toEqual(receipt)
    const denied = waitFor(stranger, 'message:error')
    stranger.send(JSON.stringify({ ...command, id: crypto.randomUUID() }))
    expect(await denied).toMatchObject({ reason: 'Чат не найден' })
    const history = await (await request(path, 'GET', undefined, b)).json()
    expect(
      history.filter((m: { id: string }) => m.id === command.id),
    ).toHaveLength(1)
  } finally {
    sender.terminate()
    recipient.terminate()
    stranger.terminate()
  }
  expect(await (await request('/chats', 'GET', undefined, c)).json()).toEqual(
    [],
  )
  expect(
    (
      await request('/auth/login', 'POST', {
        username: 'alice',
        password: 'wrong-password',
      })
    ).status,
  ).toBe(401)
  await stop()
  await start()
  expect(
    (await (await request('/me', 'GET', undefined, b)).json()).username,
  ).toBe('bob')
  expect(await (await request(path, 'GET', undefined, b)).json()).toMatchObject(
    [
      { text: 'Привет', chatId: first.id },
      { id: command.id, text: command.text },
    ],
  )
  expect(
    await (
      await request(
        '/chats?q=' + encodeURIComponent('Привет'),
        'GET',
        undefined,
        b,
      )
    ).json(),
  ).toMatchObject([{ id: first.id, username: 'alice' }])
  expect((await request('/auth/logout', 'POST', undefined, a)).status).toBe(204)
  expect((await request('/me', 'GET', undefined, a)).status).toBe(401)
  const login = await request('/auth/login', 'POST', {
    username: 'alice',
    password: 'integration-password',
  })
  expect(login.status).toBe(200)
  expect(
    await (await request('/chats', 'GET', undefined, cookieOf(login))).json(),
  ).toMatchObject([{ id: first.id, username: 'bob' }])
}, 60000)

it('читает 10 000 сообщений по точному курсору и ищет только в доступном чате', async () => {
  async function register(username: string) {
    const res = await request('/auth/register', 'POST', {
      username,
      displayName: username,
      password: 'integration-password',
    })
    return { cookie: cookieOf(res), id: (await res.json()).id }
  }
  const [reader, writer, other] = await Promise.all(
    ['reader', 'writer', 'outsider'].map(register),
  )
  const { id } = await (
    await request('/chats', 'POST', { username: 'writer' }, reader.cookie)
  ).json()
  const path = '/chats/' + id + '/messages'
  // В одной миллисекунде сотни сообщений, включая одинаковые метки времени.
  await db.pool.query(
    `INSERT INTO messages(chat_id,sender_id,text,created_at)
    SELECT $1,$2, CASE WHEN n=1 THEN 'Ранний результат' ELSE 'row-'||n END,
    '2025-01-01'::timestamptz+(n/3)*interval '1 microsecond'
    FROM generate_series(1,10000) n`,
    [id, writer.id],
  )
  const get = (suffix = '') =>
    request(path + suffix, 'GET', undefined, reader.cookie)
  expect((await get('?limit=101')).status).toBe(400)
  expect((await get('?before=bad')).status).toBe(400)
  expect(
    (await request(path + '?q=row', 'GET', undefined, other.cookie)).status,
  ).toBe(404)
  const search = await get('?q=' + encodeURIComponent('ранний'))
  expect(await search.json()).toMatchObject({
    total: 1,
    messages: [{ text: 'Ранний результат' }],
  })
  const matches = await (await get('?q=row&page=2')).json()
  expect(matches.total).toBe(9999)
  expect(matches.messages).toHaveLength(25)
  expect(await (await get('?q=row&page=999')).json()).toEqual({
    total: 9999,
    messages: [],
  })
  let response = await get()
  const ids = new Set<string>()
  let newer: string | undefined
  for (let page = 0; page < 100; page++) {
    const rows: { id: string; createdAt: string }[] = await response.json()
    expect(rows).toHaveLength(100)
    expect(response.headers.get('x-has-more')).toBe(String(page < 99))
    for (const row of rows.reverse()) {
      const key = row.createdAt + ',' + row.id
      if (newer && newer <= key) throw new Error('Нарушена сортировка истории')
      newer = key
      ids.add(row.id)
    }
    if (!page)
      expect(
        (await request(path, 'POST', { text: 'Новое' }, writer.cookie)).status,
      ).toBe(201)
    if (page < 99) response = await get('?before=' + encodeURIComponent(newer!))
  }
  expect(ids.size).toBe(10000)
  expect(await (await get('?limit=1')).json()).toMatchObject([
    { text: 'Новое' },
  ])
}, 30000)

it('синхронизирует чтение по позиции и сохраняет её при перезапуске', async () => {
  expect((await request('/health')).status).toBe(200)
  async function register(username: string) {
    const res = await request('/auth/register', 'POST', {
      username,
      displayName: username,
      password: 'integration-password',
    })
    return { cookie: cookieOf(res), id: (await res.json()).id }
  }
  const [a, b, c] = await Promise.all(
    ['author', 'receiver', 'third'].map(register),
  )
  async function create(username: string) {
    return (
      await (await request('/chats', 'POST', { username }, a.cookie)).json()
    ).id
  }
  const chatId = await create('receiver')
  const other = await create('third')
  const path = '/chats/' + chatId + '/messages'
  const first = '00000000-0000-4000-8000-000000000001'
  const last = '00000000-0000-4000-8000-000000000002'
  await db.pool.query(
    `INSERT INTO messages(id,chat_id,sender_id,created_at,text) VALUES
    ($1,$3,$4,'2026-01-01 01:00:00.000123+00','Первое'),
    ($2,$3,$4,'2026-01-01 01:00:00.000123+00','Второе')`,
    [first, last, chatId, a.id],
  )
  const send = () =>
    request(path, 'POST', { id: last, text: 'Второе' }, a.cookie)
  expect((await send()).status).toBe(201)
  const chats = async (cookie: string) =>
    (await request('/chats', 'GET', undefined, cookie)).json()
  expect(await chats(b.cookie)).toMatchObject([
    { inbox: { unread: 2, through: null }, peerRead: null },
  ])
  expect(await markRead(db.pool, a.id, chatId, last)).toBeUndefined()
  expect(await markRead(db.pool, c.id, chatId, last)).toBeUndefined()
  expect(await markRead(db.pool, c.id, other, last)).toBeUndefined()
  const connect = async (cookie: string) => {
    const client = new WebSocket(base.replace('http:', 'ws:') + '/events', {
      headers: { cookie },
    })
    await once(client, 'message')
    return client
  }
  const [writer, reader, second] = await Promise.all(
    [a.cookie, b.cookie, b.cookie].map(connect),
  )
  try {
    const responses = [writer, reader, second].map((s) =>
      once(s, 'message').then(([data]) => JSON.parse(String(data))),
    )
    reader.send(JSON.stringify({ type: 'chat:read', chatId, messageId: first }))
    const [receipt, inbox, copy] = await Promise.all(responses)
    expect(receipt).toMatchObject({
      type: 'chat:read',
      chatId,
      through: { id: first, createdAt: '2026-01-01T01:00:00.000123Z' },
    })
    expect(inbox).toMatchObject({
      type: 'chat:inbox',
      chatId,
      inbox: { unread: 1, through: { id: first } },
    })
    expect(copy).toEqual(inbox)
    await markRead(db.pool, b.id, chatId, last)
    expect(await markRead(db.pool, b.id, chatId, first)).toBeUndefined()
    expect(await markRead(db.pool, b.id, chatId, last)).toBeUndefined()
  } finally {
    for (const socket of [writer, reader, second]) socket.terminate()
  }
  await stop()
  await start()
  expect(await chats(b.cookie)).toMatchObject([
    { inbox: { unread: 0, through: { id: last } } },
  ])
  expect(await chats(a.cookie)).toContainEqual(
    expect.objectContaining({
      id: chatId,
      peerRead: expect.objectContaining({ id: last }),
    }),
  )
  await request(path, 'POST', { text: 'После рестарта' }, a.cookie)
  expect(await chats(b.cookie)).toMatchObject([
    { inbox: { unread: 1, through: { id: last } } },
  ])
}, 30000)
