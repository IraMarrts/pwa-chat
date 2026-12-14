import { useEffect, useMemo, useState } from 'react'
import type { ReadUpdate } from '@contracts/realtime'
import {
  applyReadEvent,
  mergeReads,
  type Reads,
} from '@/entities/chat/model/reads'
import { useChatList, useSearchResults } from '@/entities/chat/api/chats'
import type { Chat } from '@/entities/chat/model/chat'
import { snapshot } from '@/shared/lib/offline/storage'
import { comparePosition } from '@/shared/lib/time'

interface Preview {
  chatId: string
  id: string
  createdAt: string
  senderId: string
  text: string
}
type Subscribe = (receive: (message: Preview) => void) => () => void

function withPreview(chat: Chat, message?: Preview): Chat {
  if (
    !message ||
    (chat.previewAt &&
      comparePosition(
        message.createdAt,
        message.id,
        chat.previewAt,
        chat.previewId ?? '',
      ) <= 0)
  )
    return chat
  return {
    ...chat,
    previewId: message.id,
    preview: message.text,
    previewSenderId: message.senderId,
    previewAt: message.createdAt,
  }
}

export function useChats(
  owner: string,
  revision: number,
  subscribe: Subscribe,
  subscribeRead: (receive: (event: ReadUpdate) => void) => () => void,
) {
  const result = useChatList(owner, revision)
  const [reads, setReads] = useState(new Map<string, Reads>())
  useEffect(
    () =>
      subscribeRead((event) =>
        setReads((previous) => applyReadEvent(previous, event)),
      ),
    [subscribeRead],
  )
  const [updates, setUpdates] = useState(new Map<string, Preview>())
  useEffect(
    () =>
      subscribe((message) => {
        setUpdates((previous) => {
          const last = previous.get(message.chatId)
          if (
            last &&
            comparePosition(
              message.createdAt,
              message.id,
              last.createdAt,
              last.id,
            ) <= 0
          )
            return previous
          return new Map(previous).set(message.chatId, message)
        })
      }),
    [subscribe],
  )
  const data = useMemo(() => {
    if (!updates.size && !reads.size) return result?.data
    return result?.data
      ?.map((chat) =>
        mergeReads(withPreview(chat, updates.get(chat.id)), reads.get(chat.id)),
      )
      .sort(
        (a, b) =>
          comparePosition(
            b.previewAt ?? b.createdAt,
            '',
            a.previewAt ?? a.createdAt,
            '',
          ) || a.id.localeCompare(b.id),
      )
  }, [result?.data, updates, reads])
  useEffect(() => {
    if (data && !result?.offline)
      void snapshot(owner, '/chats', data.slice(0, 50)).catch(() => {})
  }, [data, owner, result?.offline])
  return result && { ...result, data }
}

/** Обновляем только активную выдачу, объединяя серию событий в один запрос. */
export function useChatSearch(
  query: string,
  revision: number,
  subscribe: Subscribe,
) {
  const [updates, setUpdates] = useState(0)
  const text = query.trim()
  useEffect(() => {
    if (!text) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = subscribe(() => {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        setUpdates((n) => n + 1)
      }, 180)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [text, subscribe])
  return useSearchResults(text, revision + updates)
}
