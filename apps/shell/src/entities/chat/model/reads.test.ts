import { expect, it } from 'vitest'
import { mergeReads } from '@/entities/chat'

it('не откатывает отметки и счётчик из-за запоздалого события или ответа списка', () => {
  const first = { createdAt: '2026-01-01T10:00:00.000111Z', id: 'b' }
  const second = { createdAt: '2026-01-01T10:00:00.000112Z', id: 'a' }
  const old = {
    peerRead: first,
    inbox: { version: 2, through: first, unread: 2 },
  }
  const fresh = {
    peerRead: second,
    inbox: { version: 3, through: second, unread: 0 },
  }
  expect(mergeReads(fresh, old)).toEqual(fresh)
  expect(mergeReads(old, fresh)).toEqual(fresh)
  expect(
    mergeReads({ ...fresh, peerRead: first }, { ...old, peerRead: second }),
  ).toEqual(fresh)
})
