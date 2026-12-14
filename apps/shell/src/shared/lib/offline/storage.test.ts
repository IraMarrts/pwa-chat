import 'fake-indexeddb/auto'
import { openDB, deleteDB } from 'idb'
import { afterEach, expect, it, vi } from 'vitest'
import {
  forgetAccount,
  localOutbox,
  offlineSession,
  rememberAccount,
  snapshot,
} from '@/shared/lib/offline/storage'

const alice = {
  id: crypto.randomUUID(),
  username: 'alice',
  displayName: 'Алиса',
}
const message = {
  id: crypto.randomUUID(),
  senderId: alice.id,
  chatId: 'room',
  text: 'Из очереди',
  createdAt: new Date().toISOString(),
}
afterEach(async () => {
  await deleteDB('web-telegram-offline')
  vi.useRealTimers()
})

it('после суток офлайн закрывает историю, а после проверки владельца восстанавливает очередь v1 с исходным UUID', async () => {
  const legacy = await openDB('web-telegram-offline', 1, {
    upgrade(db) {
      db.createObjectStore('session')
      db.createObjectStore('snapshots')
    },
  })
  await legacy.put(
    'session',
    { account: alice, verified: Date.now(), outbox: [message] },
    'active',
  )
  await legacy.put('snapshots', { saved: Date.now(), data: ['room'] }, '/chats')
  legacy.close()

  vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
  expect(await offlineSession()).toBeNull()
  await expect(localOutbox(alice.id)).rejects.toThrow()
  await rememberAccount(alice)
  expect(await snapshot(alice.id, '/chats')).toBeUndefined()
  expect(await localOutbox(alice.id)).toEqual([message])
})

it('отличает потерю авторизации от явного выхода и разделяет очереди владельцев', async () => {
  const bob = { ...alice, id: crypto.randomUUID() }
  await rememberAccount(bob)
  const pending = { ...message, senderId: bob.id }
  await localOutbox(bob.id, () => [pending])
  await rememberAccount(null)
  await rememberAccount(alice)
  await expect(localOutbox(bob.id)).rejects.toThrow()
  await localOutbox(alice.id, () => [message])
  await rememberAccount(bob)
  expect(await localOutbox(bob.id)).toEqual([pending])

  await forgetAccount(bob.id)
  expect(await offlineSession()).toBeNull()
  await rememberAccount(bob)
  expect(await localOutbox(bob.id)).toEqual([])
  await rememberAccount(alice)
  expect(await localOutbox(alice.id)).toEqual([message])
})

it.each([undefined, '0', NaN, Infinity, Date.now() + 2 * 86400000])(
  'блокирует снимки и очередь при неверной дате проверки %s',
  async (verified) => {
    await rememberAccount(alice)
    await snapshot(alice.id, '/chats', ['room'])
    await localOutbox(alice.id, () => [message])
    const db = await openDB('web-telegram-offline', 2)
    await db.put('session', { account: alice, verified }, 'active')
    db.close()
    expect(await snapshot(alice.id, '/chats')).toBeUndefined()
    await expect(localOutbox(alice.id)).rejects.toThrow()
    expect(await offlineSession()).toBeNull()
    await rememberAccount(alice)
    expect(await snapshot(alice.id, '/chats')).toBeUndefined()
    expect(await localOutbox(alice.id)).toEqual([message])
  },
)

it('не допускает офлайн-сессию с невалидным UUID или пустым именем', async () => {
  await rememberAccount(alice)
  const db = await openDB('web-telegram-offline', 2)
  try {
    for (const account of [
      { ...alice, id: 'wrong-id' },
      { ...alice, displayName: '  ' },
    ]) {
      await db.put('session', { account, verified: Date.now() }, 'active')
      expect(await offlineSession()).toBeNull()
      await expect(localOutbox(account.id)).rejects.toThrow()
    }
  } finally {
    db.close()
  }
})
