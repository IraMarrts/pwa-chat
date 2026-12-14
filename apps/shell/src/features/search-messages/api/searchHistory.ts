import { z } from 'zod'
import { messageSchema, searchPageSize } from '@contracts/realtime'
import { request } from '@/shared/api/client'

export function searchHistory(
  chatId: string,
  q: string,
  page: number,
  signal: AbortSignal,
) {
  const params = new URLSearchParams({ q, page: String(page) })
  const response = z.object({
    total: z.int().nonnegative(),
    messages: z
      .array(messageSchema)
      .max(searchPageSize)
      .refine((rows) => rows.every((row) => row.chatId === chatId)),
  })
  return request('/chats/' + chatId + '/messages?' + params, response, {
    signal,
  })
}
