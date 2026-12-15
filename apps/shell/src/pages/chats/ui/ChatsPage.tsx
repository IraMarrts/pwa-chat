import { useSelectedChat } from '@/pages/chats/model/useSelectedChat'
import { useState, useSyncExternalStore } from 'react'
import type { Realtime } from '@/entities/message'
import { useChats } from '@/entities/chat'
import { ChatList } from '@/widgets/chat-list'
import { ChatWindow } from '@/widgets/chat-window'

const narrow = globalThis.matchMedia?.('(max-width: 700px)')
function subscribeLayout(notify: () => void) {
  narrow?.addEventListener('change', notify)
  return () => narrow?.removeEventListener('change', notify)
}

/** Загружает чаты аккаунта, выбирает диалог по id и обновляет список и историю по WebSocket-уведомлениям. */
export function ChatsPage({
  id,
  self,
  realtime,
}: {
  id?: string
  self: string
  realtime: Realtime
}) {
  const mobile = useSyncExternalStore(
    subscribeLayout,
    () => narrow?.matches ?? false,
    () => false,
  )
  const [revision, setRevision] = useState(0)
  const listRevision = revision + realtime.sync + realtime.changes
  const list = useChats(
    self,
    listRevision,
    realtime.subscribe,
    realtime.subscribeRead,
  )
  const chat = useSelectedChat(list?.data, id)
  return (
    <div className={'panels ' + (id !== undefined ? 'chat-open' : '')}>
      <ChatList
        self={self}
        chats={list?.data ?? []}
        selected={chat?.id}
        revision={listRevision}
        subscribe={realtime.subscribe}
        onChange={() => setRevision((n) => n + 1)}
      />
      {list?.error ? (
        <main className="empty" role="alert">
          {list.error}{' '}
          <button onClick={() => setRevision((n) => n + 1)}>Повторить</button>
        </main>
      ) : mobile && !id ? null : chat ? (
        <ChatWindow key={chat.id} chat={chat} self={self} realtime={realtime} />
      ) : list && id !== undefined ? (
        <main className="conversation empty" role="alert">
          Чат недоступен. <a href="#chats">Вернуться к чатам</a>
        </main>
      ) : (
        <main className="conversation empty">
          {list ? 'Начните личный чат по имени пользователя' : 'Загрузка…'}
        </main>
      )}
    </div>
  )
}
