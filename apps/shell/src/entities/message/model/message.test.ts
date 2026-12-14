import { expect, it } from 'vitest'
import { mergeSnapshot, snapshotSize } from '@/entities/message/model/history'
import { toMessage } from '@/entities/message/model/message'

it.each([
  ['alice', true],
  ['bob', false],
] as const)(
  'определяет направление для %s и учитывает часовой пояс',
  (self, outgoing) => {
    const message = {
      id: 'm',
      chatId: 'c',
      senderId: 'alice',
      text: 'Доброе утро',
      createdAt: '1970-01-01T03:00:01.250+03:00',
    }
    expect(toMessage(message, self)).toEqual({
      id: 'm',
      text: 'Доброе утро',
      time: 1250,
      outgoing,
    })
  },
)

it('оставляет в снимке самые новые сообщения при загрузке нескольких страниц от новых к старым', () => {
  const chatId = crypto.randomUUID()
  const senderId = crypto.randomUUID()
  const rows = Array.from({ length: snapshotSize + 15 }, (_, index) => ({
    id: crypto.randomUUID(),
    chatId,
    senderId,
    text: String(index),
    createdAt: new Date(index * 1000).toISOString(),
  }))
  const batch = [...rows.slice(15), ...rows.slice(0, 15)]
  const result = mergeSnapshot(chatId, [], batch)
  expect(result.at(-1)?.id).toBe(rows.at(-1)?.id)
  expect(result).toEqual(rows.slice(-snapshotSize))
})
