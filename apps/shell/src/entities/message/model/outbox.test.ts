import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import {
  confirmOutgoing,
  setDeliveryError,
  enqueue,
  readQueue,
  hasPendingMessages,
} from '@/entities/message/model/outbox'
import {
  rememberAccount,
  localOutbox,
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
  chatId: crypto.randomUUID(),
  text: 'Из очереди',
  createdAt: new Date().toISOString(),
}
it('не отправляет просроченную очередь и обрабатывает два ACK одного UUID без потери соседней команды', async () => {
  await rememberAccount(alice)
  const next = { ...message, id: crypto.randomUUID(), text: 'Следующее' }
  await localOutbox(alice.id, () => [message])
  vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000)
  await expect(localOutbox(alice.id)).rejects.toThrow()
  vi.useRealTimers()
  await rememberAccount(alice)
  const path = '/chats/' + message.chatId + '/messages'
  await snapshot(alice.id, path, [])
  expect(await localOutbox(alice.id)).toEqual([message])
  await Promise.all([
    confirmOutgoing(alice.id, message),
    localOutbox(alice.id, (rows) => [...rows, next]),
    confirmOutgoing(alice.id, message),
  ])
  expect(await localOutbox(alice.id)).toEqual([next])
  expect(await snapshot(alice.id, path)).toEqual([message])
})

it('ошибка и ACK не затрагивают другие команды с тем же UUID', async () => {
  await rememberAccount(alice)
  const otherChat = { ...message, chatId: crypto.randomUUID() }
  const otherText = { ...message, text: 'Другой текст' }
  await localOutbox(alice.id, () => [message, otherChat, otherText])
  expect(await readQueue(alice.id)).toEqual({ records: [], skipped: 3 })
  await setDeliveryError(alice.id, message, 'Сбой')
  expect(await localOutbox(alice.id)).toEqual([
    { ...message, error: 'Сбой' },
    otherChat,
    otherText,
  ])
  await confirmOutgoing(alice.id, message)
  expect(await localOutbox(alice.id)).toEqual([otherChat, otherText])
})

it('изолирует повреждённые и чужие записи, сохраняя отправку и повтор для владельца', async () => {
  await rememberAccount(alice)
  const invalid = [
    null,
    { ...message, createdAt: 'вчера', error: 'Сбой' },
    { ...message, senderId: crypto.randomUUID() },
  ]
  await localOutbox(alice.id, () => [...invalid, message])
  await enqueue(alice.id, message.chatId, 'Следующее')
  await setDeliveryError(alice.id, message, 'Сбой')
  await setDeliveryError(alice.id, message)
  const { records, skipped } = await readQueue(alice.id)
  expect(skipped).toBe(3)
  expect(records.map((row) => row.text)).toEqual([message.text, 'Следующее'])
  for (const row of records) await confirmOutgoing(alice.id, row)
  expect(await localOutbox(alice.id)).toEqual(invalid)
  expect(await hasPendingMessages(alice.id)).toBe(true)
})

it('приводит старые и новые сообщения к корректному Unicode до отправки и сопоставления ACK', async () => {
  await rememberAccount(alice)
  const malformed =
    ' 🚀' +
    String.fromCharCode(0xd800) +
    '!' +
    String.fromCharCode(0xdc00) +
    ' '
  await localOutbox(alice.id, () => [{ ...message, text: malformed }])
  await enqueue(alice.id, message.chatId, malformed)
  const { records } = await readQueue(alice.id)
  expect(records.map((row) => row.text)).toEqual(['🚀�!�', '🚀�!�'])
  expect((await localOutbox(alice.id))[1]).toMatchObject({ text: '🚀�!�' })
  for (const row of records)
    await confirmOutgoing(alice.id, { ...row, text: '🚀�!�' })
  expect(await hasPendingMessages(alice.id)).toBe(false)
})
