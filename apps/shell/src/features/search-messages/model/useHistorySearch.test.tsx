// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useHistorySearch } from '@/features/search-messages/model/useHistorySearch'
import type {
  SearchRequest,
  SearchReply,
} from '@/features/search-messages/model/protocol'
import type { StoredMessage } from '@/entities/message'

it('игнорирует запоздавший ответ и повторяет поиск после сбоя Worker', async () => {
  const workers: ControlledWorker[] = []
  class ControlledWorker {
    requests: SearchRequest[] = []
    onmessage?: (event: { data: SearchReply }) => void
    onerror?: () => void
    constructor() {
      workers.push(this)
    }
    postMessage(request: SearchRequest) {
      this.requests.push(request)
    }
    terminate() {}
    respond(query: string, position = 0) {
      const request = this.requests.find(
        (r) => r.type === 'search' && r.query === query,
      )
      if (request?.type !== 'search')
        throw new Error('Worker не получил запрос ' + query)
      this.onmessage?.({
        data: {
          type: 'results',
          requestId: request.requestId,
          total: 1,
          positions: [position],
        },
      })
    }
  }
  vi.stubGlobal('Worker', ControlledWorker)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const history: StoredMessage[] = [
    {
      id: 'm',
      chatId: 'room',
      senderId: 'bob',
      text: 'Добрый вечер',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ]
  let search: ReturnType<typeof useHistorySearch>
  function Subscriber({ query }: { query: string }) {
    search = useHistorySearch(history, query, 0)
    return null
  }
  const root = createRoot(document.createElement('div'))
  async function enter(query: string) {
    await act(async () => root.render(<Subscriber query={query} />))
    await act(async () => vi.advanceTimersByTime(100))
  }
  try {
    await enter('  ')
    expect(workers[0].requests).toEqual([
      { type: 'replaceTail', start: 0, texts: ['Добрый вечер'] },
    ])
    await enter('добрый')
    await enter('вечер')
    await act(async () => workers[0].respond('добрый'))
    expect(search!.result).toBeNull()
    await act(async () => workers[0].onerror?.())
    expect(search!.failed).toBe(true)
    await act(async () => search.retry())
    await act(async () => vi.advanceTimersByTime(100))
    await act(async () => workers[1].respond('вечер'))
    expect(search!.failed).toBe(false)
    expect(search!.result).toMatchObject({ positions: [0], total: 1 })
    await enter('веч')
    await act(async () => workers[1].respond('веч', history.length))
    expect(search!.failed).toBe(true)
    expect(search!.result).toBeNull()
  } finally {
    await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
