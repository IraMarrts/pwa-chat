import { z } from 'zod'
import { chatSearchLimit } from '@contracts/realtime'
import { request } from '@/shared/api/client'
import { useResource } from '@/shared/api/useResource'
import { chatSchema } from '@/entities/chat/model/chat'

const chats = z.array(chatSchema)
const created = z.object({ id: z.uuid() })
export function createChat(username: string) {
  return request('/chats', created, {
    method: 'POST',
    body: { username: username.trim().replace(/^@/, '') },
  })
}
export function useSearchResults(text: string, revision: number) {
  return useResource(
    text
      ? '/chats?' + new URLSearchParams({ q: text.slice(0, chatSearchLimit) })
      : null,
    chats,
    revision,
  )
}
export function useChatList(owner: string, revision: number) {
  return useResource('/chats', chats, revision, owner)
}
