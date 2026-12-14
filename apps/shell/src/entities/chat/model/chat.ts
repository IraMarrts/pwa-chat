import { z } from 'zod'
import { inboxSchema, positionSchema } from '@contracts/realtime'

const timestamp = z.iso.datetime({ offset: true })
export const chatSchema = z.object({
  id: z.uuid(),
  type: z.literal('direct'),
  createdAt: timestamp,
  peerId: z.uuid(),
  username: z.string().min(1),
  displayName: z.string().trim().min(1),
  avatar: z.string().nullable().optional(),
  inbox: inboxSchema.optional(),
  peerRead: positionSchema.nullable().optional(),
  preview: z.string().nullable(),
  previewId: z.uuid().nullable().optional(),
  previewAt: timestamp.nullable(),
  previewSenderId: z.uuid().nullable(),
})
export type Chat = z.infer<typeof chatSchema>
