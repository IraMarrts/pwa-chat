import { localOutbox } from '@/shared/lib/offline/storage'
import { historyPath, mergeSnapshot } from '@/entities/message/model/history'
import {
  outgoingSchema,
  type OutgoingRecord,
  type StoredMessage,
} from '@/entities/message/model/message'

function decodeRecord(owner: string, raw: unknown) {
  const result = outgoingSchema.safeParse(raw)
  if (result.success && result.data.senderId === owner) return result.data
}

/** Неоднозначные UUID и повреждённые записи остаются в IndexedDB до явного выхода. */
export async function readQueue(owner: string) {
  const rows = await localOutbox(owner)
  const unique = new Map<string, OutgoingRecord | null>()
  for (const raw of rows) {
    const row = decodeRecord(owner, raw)
    if (row) unique.set(row.id, unique.has(row.id) ? null : row)
  }
  const records = [...unique.values()].filter((row) => row !== null)
  return { records, skipped: rows.length - records.length }
}
export function enqueue(owner: string, chatId: string, text: string) {
  const item = outgoingSchema.safeParse({
    id: crypto.randomUUID(),
    senderId: owner,
    chatId,
    text,
    createdAt: new Date().toISOString(),
  })
  if (!item.success) throw new Error('Проверьте текст и адресата сообщения.')
  return localOutbox(owner, (rows) => [...rows, item.data])
}
export function setDeliveryError(
  owner: string,
  command: OutgoingRecord,
  error?: string,
) {
  return localOutbox(owner, (rows) =>
    rows.map((raw) => {
      const row = decodeRecord(owner, raw)
      return row && matchesCommand(row, command) ? { ...row, error } : raw
    }),
  )
}
export function matchesCommand(
  command: OutgoingRecord,
  message: StoredMessage,
) {
  return (
    command.id === message.id &&
    command.chatId === message.chatId &&
    command.senderId === message.senderId &&
    command.text === message.text
  )
}
export function confirmOutgoing(owner: string, message: StoredMessage) {
  return localOutbox(
    owner,
    (rows) => {
      const remaining = rows.filter((raw) => {
        const row = decodeRecord(owner, raw)
        return !row || !matchesCommand(row, message)
      })
      return remaining.length === rows.length ? rows : remaining
    },
    {
      path: historyPath(message.chatId),
      update(data) {
        return mergeSnapshot(message.chatId, data, [message])
      },
    },
  )
}
export async function hasPendingMessages(owner: string) {
  return (await localOutbox(owner)).length > 0
}
