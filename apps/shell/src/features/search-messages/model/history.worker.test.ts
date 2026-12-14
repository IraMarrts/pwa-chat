import { expect, it, vi } from 'vitest'
import type {
  SearchRequest,
  SearchReply,
} from '@/features/search-messages/model/protocol'

it('обновляет хвост индекса и возвращает позиции только запрошенной страницы', async () => {
  const scope = {
    postMessage: vi.fn<(reply: SearchReply) => void>(),
    onmessage: undefined as
      ((event: { data: SearchRequest }) => void) | undefined,
  }
  vi.stubGlobal('self', scope)
  try {
    await import('@/features/search-messages/model/history.worker')
    const dispatch = (data: SearchRequest) => scope.onmessage!({ data })
    dispatch({
      type: 'replaceTail',
      start: 0,
      texts: Array.from({ length: 27 }, (_, i) => 'ТЕСТ ' + i),
    })
    dispatch({
      type: 'search',
      pageSize: 25,
      requestId: 1,
      query: ' тест ',
      page: 1,
    })
    expect(scope.postMessage).toHaveBeenLastCalledWith({
      type: 'results',
      requestId: 1,
      total: 27,
      positions: [1, 0],
    })
    dispatch({ type: 'replaceTail', start: 1, texts: ['новое'] })
    dispatch({
      type: 'search',
      pageSize: 25,
      requestId: 2,
      query: 'тест',
      page: 0,
    })
    expect(scope.postMessage).toHaveBeenLastCalledWith({
      type: 'results',
      requestId: 2,
      total: 1,
      positions: [0],
    })
    dispatch({
      type: 'search',
      pageSize: 25,
      requestId: 3,
      query: 'новое',
      page: 1,
    })
    expect(scope.postMessage).toHaveBeenLastCalledWith({
      type: 'results',
      requestId: 3,
      total: 1,
      positions: [],
    })
    dispatch({ type: 'replaceTail', start: -1, texts: [] })
    expect(scope.postMessage).toHaveBeenLastCalledWith({ type: 'error' })
    dispatch({ type: 'replaceTail', start: 0, texts: [] })
    dispatch({
      type: 'search',
      pageSize: 25,
      requestId: 4,
      query: 'тест',
      page: 0,
    })
    expect(scope.postMessage).toHaveBeenLastCalledWith({
      type: 'results',
      requestId: 4,
      total: 0,
      positions: [],
    })
  } finally {
    vi.unstubAllGlobals()
  }
})
