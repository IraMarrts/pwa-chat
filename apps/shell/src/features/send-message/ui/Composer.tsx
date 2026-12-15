import { useState } from 'react'
import { useTyping } from '@/features/send-message/model/useTyping'
import { useDraft } from '@/features/send-message/model/drafts'
import { errorText } from '@/shared/lib/errorText'
import { Icon } from '@/shared/ui/Icon'

/** Передаёт текст в onSend и блокирует повторную отправку до завершения запроса. При ошибке сохраняет черновик. */
export function Composer({
  chatId,
  onSend,
  connected,
  onTyping,
}: {
  chatId: string
  onTyping: (active: boolean) => void
  connected: boolean
  onSend: (text: string) => Promise<void>
}) {
  const { text, setText, clearSent } = useDraft(chatId)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const { updateTyping, stopTyping } = useTyping(connected, onTyping)
  function changeText(value: string) {
    setText(value)
    updateTyping(value)
  }
  return (
    <form
      className="composer"
      onSubmit={async (event) => {
        event.preventDefault()
        if (!busy && text.trim()) {
          stopTyping()
          setBusy(true)
          setError('')
          try {
            await onSend(text)
            clearSent()
          } catch (err) {
            setError(errorText(err))
          } finally {
            setBusy(false)
          }
        }
      }}
    >
      <input
        disabled={busy}
        maxLength={4000}
        aria-label="Сообщение"
        placeholder="Напишите сообщение…"
        value={text}
        onBlur={stopTyping}
        onChange={(e) => changeText(e.target.value)}
      />
      <button
        type="submit"
        aria-label="Отправить"
        disabled={busy || !text.trim()}
      >
        <Icon name="plane" />
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}
