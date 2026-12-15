import { useState } from 'react'
import {
  createChat,
  useChatSearch,
  mergeReads,
  type Chat,
} from '@/entities/chat'
import type { Realtime } from '@/entities/message'
import { Avatar, toUser } from '@/entities/user'
import { Search } from '@/features/search-messages'
import { errorText } from '@/shared/lib/errorText'
import { clockTime } from '@/shared/lib/time'

/** Показывает чаты или результаты серверного поиска. При создании чата по логину обновляет список и открывает диалог. */
export function ChatList({
  self,
  chats,
  selected,
  revision,
  subscribe,
  onChange,
}: {
  self: string
  chats: Chat[]
  selected?: string
  revision: number
  subscribe: Realtime['subscribe']
  onChange: () => void
}) {
  const [query, setQuery] = useState(''),
    [username, setUsername] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const result = useChatSearch(query, revision, subscribe)
  const rows = query.trim()
    ? (result?.data ?? []).map((row) =>
        mergeReads(
          row,
          chats.find((chat) => chat.id === row.id),
        ),
      )
    : chats
  return (
    <aside className="list-panel">
      <header className="list-heading">
        <h1>Сообщения</h1>
        <span>{chats.length}</span>
      </header>
      <Search value={query} onChange={setQuery} />
      <form
        className="new-chat"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            const chat = await createChat(username)
            setUsername('')
            setQuery('')
            onChange()
            location.hash = 'chat/' + chat.id
          } catch (err) {
            setError(errorText(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <input
          aria-label="Имя собеседника"
          placeholder="@имя собеседника"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <button disabled={busy || !username.trim()}>Начать чат</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <h2 className="list-label">Все чаты</h2>
      <nav className="rows" aria-label="Список чатов">
        {rows.map((chat) => (
          <a
            key={chat.id}
            href={'#chat/' + chat.id}
            className={'chat-row ' + (selected === chat.id ? 'selected' : '')}
            aria-current={selected === chat.id ? 'page' : undefined}
          >
            <Avatar user={toUser({ ...chat, id: chat.peerId })} />
            <div className="row-body">
              <div>
                <strong>{chat.displayName}</strong>
                {chat.previewAt && (
                  <time>{clockTime(Date.parse(chat.previewAt))}</time>
                )}
              </div>
              <div>
                <p>
                  {chat.previewSenderId === self ? 'Вы: ' : ''}
                  {chat.preview ?? 'Пока нет сообщений'}
                </p>
                {!!chat.inbox?.unread && (
                  <span
                    className="unread"
                    aria-label={
                      'Непрочитанных сообщений — ' + chat.inbox.unread
                    }
                  >
                    {chat.inbox.unread}
                  </span>
                )}
              </div>
            </div>
          </a>
        ))}
        {!rows.length && (
          <p className="empty">
            {result?.error ?? (query ? 'Чаты не найдены' : 'Пока нет чатов')}
          </p>
        )}
      </nav>
    </aside>
  )
}
