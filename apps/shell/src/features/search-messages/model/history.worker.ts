import type {
  SearchRequest,
  SearchReply,
} from '@/features/search-messages/model/protocol'

const index: string[] = []
/** Возвращает одну страницу совпадений от новых сообщений к старым и общее число результатов. */
function search(
  request: Extract<SearchRequest, { type: 'search' }>,
): SearchReply {
  const needle = request.query.trim().toLowerCase()
  const positions: number[] = []
  let total = 0
  const { pageSize } = request
  const offset = request.page * pageSize
  for (let i = index.length - 1; i >= 0; i--) {
    if (!index[i].includes(needle)) continue
    if (total >= offset && positions.length < pageSize) positions.push(i)
    total++
  }
  return { type: 'results', requestId: request.requestId, positions, total }
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validRequest(value: unknown): value is SearchRequest {
  if (!value || typeof value !== 'object' || !('type' in value)) return false
  if (value.type === 'replaceTail')
    return (
      'start' in value &&
      isIndex(value.start) &&
      value.start <= index.length &&
      'texts' in value &&
      Array.isArray(value.texts) &&
      value.texts.every((t: unknown) => typeof t === 'string')
    )
  return (
    value.type === 'search' &&
    'query' in value &&
    typeof value.query === 'string' &&
    'page' in value &&
    isIndex(value.page) &&
    'pageSize' in value &&
    isIndex(value.pageSize) &&
    value.pageSize > 0 &&
    'requestId' in value &&
    isIndex(value.requestId)
  )
}

self.onmessage = (event: MessageEvent<unknown>) => {
  try {
    const request = event.data
    if (!validRequest(request)) throw new Error('Некорректный запрос поиска')
    if (request.type === 'replaceTail') {
      index.length = request.start
      for (const text of request.texts) index.push(text.toLowerCase())
    } else self.postMessage(search(request))
  } catch {
    self.postMessage({ type: 'error' } satisfies SearchReply)
  }
}
