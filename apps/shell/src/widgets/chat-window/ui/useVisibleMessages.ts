import { useEffect, type RefObject } from 'react'
import { ahead, type Chat } from '@/entities/chat'
import type { StoredMessage, Realtime } from '@/entities/message'

/** Область видимости браузера учитывает и прокрутку ленты, и скрытую мобильную панель. */
export function useVisibleMessages(
  stream: RefObject<HTMLDivElement | null>,
  chat: Chat,
  messages: StoredMessage[],
  { ready, markRead }: Realtime,
  canRead: boolean,
) {
  const { id, peerId, inbox } = chat
  useEffect(() => {
    const box = stream.current
    if (
      !box ||
      !ready ||
      !canRead ||
      !inbox?.unread ||
      typeof IntersectionObserver === 'undefined'
    )
      return
    const candidates = messages.filter(
      (message) => message.senderId === peerId && ahead(message, inbox.through),
    )
    if (!candidates.length) return
    const unread = new Set(candidates.map((message) => message.id))
    const visible = new Set<string>()
    let timer: ReturnType<typeof setTimeout>
    function report() {
      if (document.hidden) return
      for (let i = candidates.length - 1; i >= 0; i--) {
        const message = candidates[i]
        if (visible.has(message.id)) {
          markRead(id, message.id)
          break
        }
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = entry.target.getAttribute('data-message-id')
          if (!key) continue
          if (
            entry.isIntersecting &&
            entry.intersectionRect.height > 0 &&
            entry.intersectionRect.width > 0
          )
            visible.add(key)
          else visible.delete(key)
        }
        clearTimeout(timer)
        timer = setTimeout(report, 120)
      },
      { threshold: [0, 0.01] },
    )
    for (const node of box.querySelectorAll<HTMLElement>('.bubble.in')) {
      if (unread.has(node.dataset.messageId ?? '')) observer.observe(node)
    }
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [stream, id, peerId, inbox, messages, canRead, ready, markRead])
}
