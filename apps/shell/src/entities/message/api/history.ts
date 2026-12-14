import { request } from '@/shared/api/client'
import { historyPageSize } from '@contracts/realtime'
import {
  historySchema,
  type StoredMessage,
} from '@/entities/message/model/message'
import { historyPath, compareMessages } from '@/entities/message/model/history'

export async function fetchHistory(
  chatId: string,
  signal: AbortSignal,
  before?: StoredMessage,
) {
  const path = historyPath(chatId)
  const suffix = before
    ? '?before=' + encodeURIComponent(before.createdAt + ',' + before.id)
    : ''
  let more = false
  const messages = await request(
    path + suffix,
    historySchema(chatId).max(historyPageSize),
    {
      signal,
      onHeaders(headers) {
        more = headers.get('X-Has-More') === 'true'
      },
    },
  )
  if (
    (more && !messages.length) ||
    messages.some(
      (row, i) =>
        (before && compareMessages(row, before) >= 0) ||
        (i > 0 && compareMessages(row, messages[i - 1]) <= 0),
    )
  )
    throw new Error('Некорректный порядок сообщений.')
  return { messages, more }
}
