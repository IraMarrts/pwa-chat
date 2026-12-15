import { z } from 'zod'
import { commandText, messageSchema } from '@contracts/realtime'

export interface Message {
  id: string
  text: string
  outgoing: boolean
  time: number
}
export type StoredMessage = z.infer<typeof messageSchema>
export const outgoingSchema = messageSchema.extend({
  text: commandText,
  error: z.string().optional(),
})
export type OutgoingRecord = z.infer<typeof outgoingSchema>
export const historySchema = (chatId: string) =>
  z
    .array(messageSchema)
    .refine((rows) => rows.every((row) => row.chatId === chatId))
/** Переводит дату сообщения в миллисекунды и определяет направление по идентификатору текущего пользователя. */
export function toMessage(message: StoredMessage, self: string): Message {
  return {
    id: message.id,
    text: message.text,
    time: Date.parse(message.createdAt),
    outgoing: message.senderId === self,
  }
}
