import {
  historySchema,
  type StoredMessage,
  type OutgoingRecord,
} from '@/entities/message/model/message'
import { comparePosition } from '@/shared/lib/time'

export const historyPath = (chatId: string) => '/chats/' + chatId + '/messages'
export const snapshotSize = 100
export const historyRetention = { prefix: '/chats/', limit: 10 }

/** Серверная запись имеет приоритет перед локальным временем той же команды. */
export function mergeMessages(
  chatId: string,
  history: StoredMessage[],
  live: StoredMessage[],
  pending: OutgoingRecord[] = [],
) {
  const byId = new Map<string, StoredMessage>()
  for (const batch of [pending, history, live])
    for (const message of batch)
      if (message.chatId === chatId) byId.set(message.id, message)
  return [...byId.values()].sort(compareMessages)
}

export function compareMessages(a: StoredMessage, b: StoredMessage) {
  return comparePosition(a.createdAt, a.id, b.createdAt, b.id)
}

/** Пришедшее событие может опередить REST или подтверждение из другой вкладки. */
export function mergeSnapshot(
  chatId: string,
  data: unknown,
  incoming: StoredMessage[],
) {
  const cached = historySchema(chatId).max(snapshotSize).safeParse(data)
  return mergeMessages(
    chatId,
    cached.success ? cached.data : [],
    incoming,
  ).slice(-snapshotSize)
}
