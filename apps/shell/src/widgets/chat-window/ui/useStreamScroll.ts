import { useLayoutEffect, useRef } from 'react'
import type { StoredMessage } from '@/entities/message'

/** Компенсируем только высоту, добавленную перед старой первой строкой.
 * Одновременное пополнение хвоста на позицию чтения не влияет. */
export function useStreamScroll(
  messages: StoredMessage[],
  hidden: boolean,
  more: boolean,
  error: string,
) {
  const stream = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null)
  useLayoutEffect(() => {
    const box = stream.current
    if (!box || hidden) return
    const position = (row: HTMLElement) =>
      row.getBoundingClientRect().top -
      box.getBoundingClientRect().top +
      box.scrollTop
    const previous = anchor.current
    if (follow.current) box.scrollTop = box.scrollHeight
    else if (previous && box.contains(previous.row))
      box.scrollTop += position(previous.row) - previous.top
    const row = box.querySelector<HTMLElement>('[data-message-id]')
    anchor.current = row ? { row, top: position(row) } : null
  }, [messages, hidden, more, error])
  function onScroll() {
    const box = stream.current
    if (box && !hidden)
      follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48
  }
  return { stream, onScroll }
}
