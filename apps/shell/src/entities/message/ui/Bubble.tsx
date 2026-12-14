import type { Message } from '@/entities/message/model/message'
import { clockTime } from '@/shared/lib/time'

/** Отображает текст и локальное время сообщения с оформлением для его направления. */
export function Bubble({
  message,
  status = 'sent',
  read = false,
  onRetry,
  reason,
}: {
  message: Message
  read?: boolean
  status?: 'sending' | 'sent' | 'error'
  onRetry?: () => void
  reason?: string
}) {
  return (
    <li
      data-message-id={message.id}
      className={'bubble ' + (message.outgoing ? 'out' : 'in')}
    >
      <span>{message.text}</span>
      <small>
        {clockTime(message.time)}{' '}
        {message.outgoing && (
          <span>
            {status === 'sending'
              ? 'Отправляется'
              : status === 'error'
                ? 'Ошибка'
                : read
                  ? 'Прочитано'
                  : 'Отправлено'}
          </span>
        )}
      </small>
      {status === 'error' && (
        <div>
          {reason} <button onClick={onRetry}>Повторить</button>
        </div>
      )}
    </li>
  )
}
