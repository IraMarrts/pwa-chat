import { useEffect, useState } from 'react'
import type { StoredMessage } from '@/entities/message'
import { searchHistory } from '@/features/search-messages/api/searchHistory'
import { useHistorySearch } from '@/features/search-messages/model/useHistorySearch'

type Results = { total: number; messages: StoredMessage[] }
export function useMessageSearch(
  chatId: string,
  messages: StoredMessage[],
  offline: boolean,
) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [loadedOnly, setLoadedOnly] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const local = offline || loadedOnly || unavailable
  const [response, setResponse] = useState<{ key: string; result: Results }>()
  function reset() {
    setPage(0)
    setUnavailable(false)
  }
  useEffect(reset, [offline, chatId])
  const text = query.trim()
  const key = JSON.stringify([chatId, text, page, messages.at(-1)?.id])
  useEffect(() => {
    setResponse(undefined)
    if (!text || local) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      searchHistory(chatId, text, page, signal)
        .then((result) => {
          if (!signal.aborted) setResponse({ key, result })
        })
        .catch(() => {
          if (signal.aborted) return
          setPage(0)
          setUnavailable(true)
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [chatId, text, page, key, local])
  const remote = response?.key === key ? response : undefined
  const worker = useHistorySearch(messages, text, page, local)
  const result = local
    ? worker.result && {
        total: worker.result.total,
        messages: worker.result.positions.map((i) => messages[i]),
      }
    : remote?.result
  return {
    result,
    unavailable,
    failed: local && worker.failed,
    page,
    previous: () => setPage((p) => Math.max(0, p - 1)),
    next: () => setPage((p) => p + 1),
    query,
    changeQuery(value: string) {
      setQuery(value)
      reset()
    },
    loadedOnly,
    changeSource(value: boolean) {
      setLoadedOnly(value)
      reset()
    },
    retry: () => {
      if (worker.failed) worker.retry()
      reset()
    },
  }
}
