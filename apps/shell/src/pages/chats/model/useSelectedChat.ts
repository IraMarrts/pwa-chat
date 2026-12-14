import { useEffect, useState } from 'react'
import type { Chat } from '@/entities/chat'

/** Порядок списка определяет только первоначальный выбор. Явный маршрут всегда имеет приоритет. */
export function useSelectedChat(chats: Chat[] | undefined, routeId?: string) {
  const [selectedId, setSelectedId] = useState<string>()
  const id = routeId ?? selectedId ?? chats?.[0]?.id
  const chat = chats?.find((item) => item.id === id)
  const currentId = chat?.id
  useEffect(() => {
    if (currentId) setSelectedId(currentId)
  }, [currentId])
  return chat
}
