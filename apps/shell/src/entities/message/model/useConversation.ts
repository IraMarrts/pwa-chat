import { useMemo } from 'react'
import { useHistory } from '@/entities/message/model/useHistory'
import { mergeMessages } from '@/entities/message/model/history'
import type { Realtime } from '@/entities/message/model/useRealtime'

export function useConversation(
  owner: string,
  chatId: string,
  realtime: Realtime,
) {
  const { outbox } = realtime
  const history = useHistory(owner, chatId, realtime)
  const { messages } = history
  const queued = useMemo(
    () =>
      new Map(
        outbox
          .filter((row) => row.chatId === chatId)
          .map((row) => [row.id, row]),
      ),
    [chatId, outbox],
  )
  const timeline = useMemo(
    () =>
      queued.size ? mergeMessages(chatId, messages, [], outbox) : messages,
    [chatId, messages, outbox, queued],
  )
  function delivery(id: string) {
    const pending = queued.get(id)
    const status = !pending ? 'sent' : pending.error ? 'error' : 'sending'
    return { status, reason: pending?.error } as const
  }
  return {
    ...history,
    timeline,
    delivery,
    loading: history.busy && !messages.length,
  }
}
