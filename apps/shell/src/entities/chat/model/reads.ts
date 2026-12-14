import type { Inbox, ReadPosition, ReadUpdate } from '@contracts/realtime'
import { comparePosition } from '@/shared/lib/time'

export interface Reads {
  inbox?: Inbox
  peerRead?: ReadPosition | null
}

export function ahead(position: ReadPosition, other?: ReadPosition | null) {
  return (
    !other ||
    comparePosition(
      position.createdAt,
      position.id,
      other.createdAt,
      other.id,
    ) > 0
  )
}

/** Поздний ответ REST или старое событие другого устройства не откатывает состояние. */
export function mergeReads<T extends Reads>(current: T, update?: Reads): T {
  if (!update) return current
  let next = current
  if (
    update.inbox &&
    (!current.inbox || update.inbox.version > current.inbox.version)
  )
    next = { ...next, inbox: update.inbox }
  if (update.peerRead && ahead(update.peerRead, current.peerRead))
    next = { ...next, peerRead: update.peerRead }
  return next
}

export function applyReadEvent(
  previous: Map<string, Reads>,
  event: ReadUpdate,
) {
  const current = previous.get(event.chatId) ?? {}
  const next = mergeReads(
    current,
    event.type === 'chat:read'
      ? { peerRead: event.through }
      : { inbox: event.inbox },
  )
  return next === current ? previous : new Map(previous).set(event.chatId, next)
}
