import { useEffect, useRef, useState } from 'react'
import SearchWorker from '@/features/search-messages/model/history.worker?worker'
import type { StoredMessage } from '@/entities/message'
import {
  pageSize,
  resultsSchema,
  type SearchRequest,
  type SearchReply,
} from '@/features/search-messages/model/protocol'

/** Синхронизирует текстовый индекс порциями и принимает ответ только на актуальный запрос. */
export function useHistorySearch(
  messages: StoredMessage[],
  query: string,
  page: number,
  enabled = true,
) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [indexed, setIndexed] = useState<StoredMessage[] | null>(null)
  const [result, setResult] = useState<Extract<
    SearchReply,
    { type: 'results' }
  > | null>(null)
  const worker = useRef<Worker | null>(null)
  const sent = useRef<StoredMessage[]>([])
  const latest = useRef(0)
  useEffect(() => {
    setFailed(false)
    setIndexed(null)
    setResult(null)
    sent.current = []
    if (!enabled) return
    let instance: Worker
    try {
      instance = new SearchWorker()
    } catch {
      setFailed(true)
      return
    }
    worker.current = instance
    const fail = () => {
      if (worker.current === instance) {
        instance.terminate()
        worker.current = null
        setResult(null)
        setFailed(true)
      }
    }
    instance.onerror = fail
    instance.onmessageerror = fail
    instance.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (worker.current !== instance) return
      const reply = resultsSchema.safeParse(data)
      if (!reply.success) return fail()
      const { requestId, positions, total } = reply.data
      if (requestId !== latest.current) return
      const length = sent.current.length
      if (
        total > length ||
        positions.length > total ||
        positions.some(
          (i, n) => i >= length || (n > 0 && i >= positions[n - 1]),
        )
      )
        return fail()
      setResult(reply.data)
    }
    return () => {
      instance.terminate()
      worker.current = null
    }
  }, [attempt, enabled])

  useEffect(() => {
    const instance = worker.current
    if (!instance) return
    let offset = 0
    let timer: ReturnType<typeof setTimeout>
    const batchSize = 256
    // Проверку неизменённого префикса также делим на порции для больших историй.
    function sync() {
      if (worker.current !== instance || !instance) return
      const end = Math.min(offset + batchSize, messages.length)
      while (
        offset < end &&
        sent.current[offset]?.text === messages[offset].text
      )
        offset++
      try {
        if (
          offset < end ||
          (end === messages.length && sent.current.length > end)
        ) {
          instance.postMessage({
            type: 'replaceTail',
            start: offset,
            texts: messages.slice(offset, end).map((m) => m.text),
          } satisfies SearchRequest)
          sent.current.length = offset
          for (; offset < end; offset++) sent.current.push(messages[offset])
        }
        if (offset === messages.length) setIndexed(messages)
        else timer = setTimeout(sync, 0)
      } catch {
        setFailed(true)
      }
    }
    sync()
    return () => clearTimeout(timer)
  }, [messages, attempt, enabled])
  useEffect(() => {
    const instance = worker.current
    const requestId = ++latest.current
    setResult(null)
    if (!instance || indexed !== messages || !query.trim()) return
    const timer = setTimeout(() => {
      try {
        instance.postMessage({
          type: 'search',
          requestId,
          query,
          page,
          pageSize,
        } satisfies SearchRequest)
      } catch {
        setFailed(true)
      }
    }, 100)
    return () => {
      clearTimeout(timer)
      latest.current++
    }
  }, [messages, indexed, query, page, attempt, enabled])
  return {
    failed,
    result: indexed === messages ? result : null,
    retry: () => setAttempt((n) => n + 1),
  }
}
