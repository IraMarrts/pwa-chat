import { Fragment, useCallback, useRef, useState } from 'react'
import { useStreamScroll } from '@/widgets/chat-window/ui/useStreamScroll'
import { ahead, type Chat } from '@/entities/chat'
import { useVisibleMessages } from '@/widgets/chat-window/ui/useVisibleMessages'
import {
  Bubble,
  toMessage,
  type Realtime,
  useConversation,
} from '@/entities/message'
import { Avatar, toUser } from '@/entities/user'
import { HistorySearch } from '@/features/search-messages'
import { Composer } from '@/features/send-message'
import { Icon } from '@/shared/ui/Icon'
import { useOnline } from '@/shared/lib/useOnline'

/** Загружает историю выбранного чата, группирует сообщения по дням и прокручивает ленту к последнему сообщению. */
export function ChatWindow({
  chat,
  self,
  realtime,
}: {
  chat: Chat
  self: string
  realtime: Realtime
}) {
  const updateTyping = useCallback(
    (active: boolean) => realtime.setTyping(chat.id, active),
    [chat.id, realtime.setTyping],
  )
  const {
    messages,
    timeline,
    delivery,
    loading,
    synchronized,
    recovering,
    error,
    more,
    busy,
    loadEarlier,
    retry,
  } = useConversation(self, chat.id, realtime)
  const [searching, setSearching] = useState(false)
  const online = useOnline()
  const { stream, onScroll } = useStreamScroll(
    timeline,
    searching,
    more && online,
    error,
  )
  useVisibleMessages(
    stream,
    chat,
    messages,
    realtime,
    !searching && synchronized,
  )
  function isRead(message: (typeof messages)[number]) {
    return (
      message.senderId === self &&
      !!chat.peerRead &&
      !ahead(message, chat.peerRead)
    )
  }
  const searchButton = useRef<HTMLButtonElement>(null)
  function closeSearch() {
    setSearching(false)
    searchButton.current?.focus()
  }
  return (
    <main className="conversation">
      <header className="person">
        <a className="back" href="#chats" aria-label="Назад к чатам">
          <Icon name="back" />
        </a>
        <Avatar user={toUser({ ...chat, id: chat.peerId })} />
        <div>
          <h2>{chat.displayName}</h2>
          <span role="status">
            {realtime.typingChats.has(chat.id)
              ? chat.displayName + ' печатает…'
              : '@' +
                chat.username +
                (realtime.ready ? ' · Подключено' : ' · Без соединения')}
          </span>
        </div>
        <button
          className="history-toggle"
          ref={searchButton}
          aria-label="Поиск в переписке"
          title="Поиск в переписке"
          aria-expanded={searching}
          onClick={() => setSearching((open) => !open)}
        >
          <Icon name="search" />
        </button>
      </header>
      {searching &&
        (loading ? (
          <p role="status">Загрузка истории…</p>
        ) : (
          <HistorySearch
            chatId={chat.id}
            offline={!online}
            messages={messages}
            self={self}
            isRead={isRead}
            onClose={closeSearch}
          />
        ))}
      {recovering && !searching && (
        <div className="connection-status" role="status">
          История неполная. Повторяем загрузку.{' '}
          <button type="button" disabled={busy} onClick={retry}>
            Повторить
          </button>
        </div>
      )}
      <div
        className="stream"
        hidden={searching}
        ref={stream}
        onScroll={onScroll}
      >
        {error && !recovering && (
          <p>
            <span role="alert">{error}</span>{' '}
            <button onClick={retry}>Повторить</button>
          </p>
        )}
        {more && online && (
          <button
            className="earlier"
            disabled={busy}
            onClick={() => void loadEarlier()}
          >
            Показать более ранние сообщения
          </button>
        )}
        <ol aria-label="История сообщений" className="messages">
          {timeline.map((m, i) => {
            const date = new Date(m.createdAt)
            const startsDay =
              i === 0 ||
              date.toDateString() !==
                new Date(timeline[i - 1].createdAt).toDateString()
            return (
              <Fragment key={m.id}>
                {startsDay && (
                  <li className="day">
                    {date.toLocaleDateString('ru-RU', {
                      day: 'numeric',
                      month: 'long',
                    })}
                  </li>
                )}
                <Bubble
                  message={toMessage(m, self)}
                  read={isRead(m)}
                  {...delivery(m.id)}
                  onRetry={() => void realtime.retryMessage(m.id)}
                />
              </Fragment>
            )
          })}
        </ol>
      </div>
      {realtime.queueError && <p role="alert">{realtime.queueError}</p>}
      {!realtime.ready && (
        <p className="connection-status" role="status">
          Соединение прервано. Сообщения ждут отправки.
        </p>
      )}
      <Composer
        chatId={chat.id}
        onTyping={updateTyping}
        connected={realtime.ready}
        onSend={(text) => realtime.send(chat.id, text)}
      />
    </main>
  )
}
