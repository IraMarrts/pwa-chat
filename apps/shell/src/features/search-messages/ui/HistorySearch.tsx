import { Bubble, toMessage, type StoredMessage } from '@/entities/message'
import { useMessageSearch } from '@/features/search-messages/model/useMessageSearch'
import { pageSize } from '@/features/search-messages/model/protocol'
import { Icon } from '@/shared/ui/Icon'

/** Отображает страницу совпадений из истории открытого диалога. */
export function HistorySearch({
  messages,
  chatId,
  offline,
  self,
  isRead,
  onClose,
}: {
  messages: StoredMessage[]
  chatId: string
  offline: boolean
  self: string
  isRead: (message: StoredMessage) => boolean
  onClose: () => void
}) {
  const {
    result,
    failed,
    retry,
    unavailable,
    query,
    changeQuery,
    loadedOnly,
    changeSource,
    page,
    previous,
    next,
  } = useMessageSearch(chatId, messages, offline)
  return (
    <section className="history-search" aria-label="Поиск в переписке">
      <div className="history-tools">
        <label className="search">
          <Icon name="search" size={18} />
          <input
            type="search"
            maxLength={4000}
            autoFocus
            aria-label="Текст сообщения"
            placeholder="Найти в переписке…"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
            }}
          />
        </label>
        <button onClick={onClose}>Закрыть</button>
      </div>
      {offline ? (
        <span role="status">
          Без сети · поиск только по загруженным сообщениям
        </span>
      ) : (
        <label>
          <input
            type="checkbox"
            checked={loadedOnly}
            onChange={(event) => changeSource(event.target.checked)}
          />{' '}
          Только загруженные сообщения
        </label>
      )}
      {unavailable && !failed && (
        <span role="status">
          Сервер недоступен. Поиск только по загруженным сообщениям.{' '}
          <button onClick={retry}>Повторить</button>
        </span>
      )}
      {failed ? (
        <p role="alert">
          Не удалось запустить поиск. <button onClick={retry}>Повторить</button>
        </p>
      ) : (
        query.trim() && (
          <>
            <p role="status">
              {result
                ? result.total
                  ? 'Найдено: ' + result.total
                  : 'Совпадений нет'
                : 'Ищем…'}
            </p>
            {result && (
              <>
                <ol className="history-matches" aria-label="Результаты поиска">
                  {result.messages.map((message) => (
                    <Bubble
                      key={message.id}
                      read={isRead(message)}
                      message={toMessage(message, self)}
                    />
                  ))}
                </ol>
                {(page > 0 || result.total > pageSize) && (
                  <nav aria-label="Страницы результатов">
                    <button disabled={page === 0} onClick={previous}>
                      Назад
                    </button>
                    <span>
                      {page + 1} /{' '}
                      {Math.max(1, Math.ceil(result.total / pageSize))}
                    </span>
                    <button
                      disabled={(page + 1) * pageSize >= result.total}
                      onClick={next}
                    >
                      Далее
                    </button>
                  </nav>
                )}
              </>
            )}
          </>
        )
      )}
    </section>
  )
}
