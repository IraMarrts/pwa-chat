import { z } from 'zod'

// В режиме Unicode целые пары суррогатов (например, эмодзи) остаются без изменений.
export const commandText = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .transform((text) => text.replace(/\p{Surrogate}/gu, '\uFFFD'))

export const messageBody = z.strictObject({
  id: z.uuid().optional(),
  text: commandText,
})
export const sendEvent = messageBody.extend({
  type: z.literal('message:send'),
  chatId: z.uuid(),
  id: z.uuid(),
})
export const typingEvent = z.strictObject({
  type: z.literal('chat:typing'),
  chatId: z.uuid(),
  active: z.boolean(),
})
export const readEvent = z.strictObject({
  type: z.literal('chat:read'),
  chatId: z.uuid(),
  messageId: z.uuid(),
})
export const positionSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
})
export const inboxSchema = z.object({
  through: positionSchema.nullable(),
  unread: z.int().nonnegative(),
  version: z.int().nonnegative(),
})
export type Inbox = z.infer<typeof inboxSchema>
export type ReadPosition = z.infer<typeof positionSchema>
export type Command =
  | z.infer<typeof sendEvent>
  | z.infer<typeof typingEvent>
  | z.infer<typeof readEvent>

export const messageSchema = z.object({
  id: z.uuid(),
  chatId: z.uuid(),
  senderId: z.uuid(),
  text: z
    .string()
    .min(1)
    .max(4000)
    .refine((text) => text.trim().length > 0),
  createdAt: z.iso.datetime({ offset: true }),
})

export const events = z.discriminatedUnion('type', [
  z.object({ type: z.literal('connection:ready'), userId: z.uuid() }),
  z.object({ type: z.literal('chats:changed') }),
  z.object({
    type: z.literal('protocol:error'),
    reason: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal('chat:typing'),
    chatId: z.uuid(),
    active: z.boolean(),
  }),
  z.object({
    type: z.literal('chat:inbox'),
    chatId: z.uuid(),
    inbox: inboxSchema,
  }),
  z.object({
    type: z.literal('chat:read'),
    chatId: z.uuid(),
    through: positionSchema,
  }),
  z.object({ type: z.literal('message:new'), message: messageSchema }),
  z.object({
    type: z.literal('message:ack'),
    id: z.uuid(),
    message: messageSchema,
  }),
  z.object({
    type: z.literal('message:error'),
    id: z.uuid(),
    reason: z.string().trim().min(1),
  }),
])
export type ServerEvent = z.infer<typeof events>
export type ReadUpdate = Extract<
  ServerEvent,
  { type: 'chat:read' | 'chat:inbox' }
>

export const historyPageSize = 100
export const searchPageSize = 25
export const chatSearchLimit = 256
