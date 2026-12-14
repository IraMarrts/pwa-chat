import { z } from 'zod'
import { searchPageSize as pageSize } from '@contracts/realtime'

export { pageSize }

/** Позиция текста в индексе совпадает с позицией сообщения в снимке истории. */
export type SearchRequest =
  | { type: 'replaceTail'; start: number; texts: string[] }
  | {
      type: 'search'
      requestId: number
      query: string
      page: number
      pageSize: number
    }

export const resultsSchema = z.object({
  type: z.literal('results'),
  requestId: z.int().nonnegative(),
  total: z.int().nonnegative(),
  positions: z.array(z.int().nonnegative()).max(pageSize),
})

export type SearchReply = z.infer<typeof resultsSchema> | { type: 'error' }
