import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import type { Pool } from 'pg'
import { z } from 'zod'
import {
  readEvent,
  sendEvent,
  typingEvent,
  type ServerEvent,
  type messageSchema,
} from '@contracts/realtime'
import { sessionDigest } from './auth'
import { markRead, participants } from './inbox'
import { transaction } from './db'

// node-postgres преобразует timestamptz в Date с потерей микросекунд.
export const messageFields = `id,chat_id AS "chatId",sender_id AS "senderId",text,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"`
export { messageBody } from '@contracts/realtime'

export type MessageRow = z.infer<typeof messageSchema>
type TypingLease = {
  chatId: string
  peers: string[]
  timer: ReturnType<typeof setTimeout>
}
type SocketSession = {
  userId: string
  digest: string
  expires: number
  typing?: TypingLease
  alive: boolean
}

/** Проверяет Origin при открытии WebSocket и в REST-запросах того же приложения. */
export function validOrigin(
  origin: string | undefined,
  host: string | undefined,
) {
  try {
    return !origin || new URL(origin).host === host
  } catch {
    return false
  }
}

/** Подключает протокол доставки к HTTP-серверу. Активные вкладки подписаны на все чаты своего аккаунта. */
export function attachRealtime(server: Server, pool: Pool) {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 })
  const sessions = new Map<WebSocket, SocketSession>()
  function send(socket: WebSocket, event: ServerEvent) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event))
  }
  function notify(ids: string[], event: ServerEvent) {
    for (const [socket, session] of sessions) {
      if (session.expires <= Date.now()) {
        socket.terminate()
        continue
      }
      if (ids.includes(session.userId)) send(socket, event)
    }
  }
  /** Уникальный ключ сообщения защищает от повторной записи, включая одновременные повторы с разных соединений. */
  async function publish(
    sender: string,
    chatId: string,
    text: string,
    id: string = randomUUID(),
  ) {
    const members = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM chat_members WHERE chat_id=$1',
      [chatId],
    )
    const ids = members.rows.map((member) => member.user_id)
    if (!ids.includes(sender))
      throw Object.assign(new Error('Чат не найден'), { status: 404 })
    const inserted = await transaction(pool, async (client) => {
      const result = await client.query<MessageRow>(
        'INSERT INTO messages(id,chat_id,sender_id,text) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING ' +
          messageFields,
        [id, chatId, sender, text],
      )
      if (!result.rowCount) return
      return {
        message: result.rows[0],
        members: await participants(client, chatId),
      }
    })
    if (inserted) {
      notify(ids, { type: 'message:new', message: inserted.message })
      for (const { userId, inbox } of inserted.members)
        if (userId !== sender)
          notify([userId], { type: 'chat:inbox', chatId, inbox })
      return inserted.message
    }
    const existing = await pool.query<MessageRow>(
      'SELECT ' +
        messageFields +
        ' FROM messages WHERE id=$1 AND chat_id=$2 AND sender_id=$3 AND text=$4',
      [id, chatId, sender, text],
    )
    if (!existing.rowCount)
      throw Object.assign(new Error('Конфликт идентификатора сообщения'), {
        status: 409,
      })
    return existing.rows[0]
  }
  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (
      req.url !== '/api/events' ||
      !validOrigin(req.headers.origin, req.headers.host)
    )
      return socket.destroy()
    try {
      const digest = sessionDigest(req.headers.cookie)
      const { rows } = await pool.query<{ user_id: string; expires_at: Date }>(
        'SELECT user_id,expires_at FROM sessions WHERE digest=$1 AND expires_at>now()',
        [digest],
      )
      if (!rows[0] || !digest) return socket.destroy()
      ws.handleUpgrade(req, socket, head, (client) => {
        const session: SocketSession = {
          userId: rows[0].user_id,
          digest,
          expires: rows[0].expires_at.getTime(),
          alive: true,
        }
        sessions.set(client, session)
        client.on('pong', () => {
          session.alive = true
        })
        let typingVersion = 0
        /** Снимает статус вкладки. Другие вкладки того же аккаунта могут продолжать набор. */
        function stopTyping() {
          const lease = session.typing
          if (!lease) return
          clearTimeout(lease.timer)
          session.typing = undefined
          const stillTyping = Array.from(sessions.values()).some(
            (other) =>
              other.userId === session.userId &&
              other.typing?.chatId === lease.chatId,
          )
          if (!stillTyping)
            notify(lease.peers, {
              type: 'chat:typing',
              chatId: lease.chatId,
              active: false,
            })
        }
        async function updateTyping(chatId: string, active: boolean) {
          const version = ++typingVersion
          if (session.typing?.chatId !== chatId || !active) stopTyping()
          if (!active) return
          let peers = session.typing?.peers
          if (!peers) {
            const result = await pool.query<{ user_id: string }>(
              'SELECT other.user_id FROM chat_members mine JOIN chat_members other ON other.chat_id=mine.chat_id AND other.user_id<>mine.user_id WHERE mine.chat_id=$1 AND mine.user_id=$2',
              [chatId, session.userId],
            )
            if (
              version !== typingVersion ||
              !sessions.has(client) ||
              !result.rowCount
            )
              return
            peers = result.rows.map((row) => row.user_id)
          }
          if (session.typing) clearTimeout(session.typing.timer)
          notify(peers, { type: 'chat:typing', chatId, active: true })
          session.typing = {
            chatId,
            peers,
            timer: setTimeout(stopTyping, 4500),
          }
        }
        client.on('close', () => {
          sessions.delete(client)
          stopTyping()
        })
        client.on('error', () => client.terminate())
        client.on('message', async (data, isBinary) => {
          if (isBinary) return client.close(1003)
          if (session.expires <= Date.now() || !sessions.has(client))
            return client.close(1008)
          let id: string | undefined
          try {
            const raw: unknown = JSON.parse(data.toString())
            if (!raw || typeof raw !== 'object') throw new SyntaxError()
            if ('type' in raw && raw.type === 'chat:read') {
              const { chatId, messageId } = readEvent.parse(raw)
              const members = await markRead(
                pool,
                session.userId,
                chatId,
                messageId,
              )
              const mine = members?.find(
                (member) => member.userId === session.userId,
              )
              if (members && mine?.inbox.through) {
                notify([session.userId], {
                  type: 'chat:inbox',
                  chatId,
                  inbox: mine.inbox,
                })
                const peers = members
                  .filter((member) => member !== mine)
                  .map((member) => member.userId)
                notify(peers, {
                  type: 'chat:read',
                  chatId,
                  through: mine.inbox.through,
                })
              }
              return
            }
            if ('type' in raw && raw.type === 'chat:typing') {
              const event = typingEvent.parse(raw)
              await updateTyping(event.chatId, event.active)
              return
            }
            if ('type' in raw && raw.type === 'message:send' && 'id' in raw)
              id = z.uuid().safeParse(raw.id).data
            const event = sendEvent.parse(raw)
            const message = await publish(
              session.userId,
              event.chatId,
              event.text,
              event.id,
            )
            send(client, { type: 'message:ack', id: event.id, message })
          } catch (error) {
            const reason =
              error instanceof Error && 'status' in error
                ? error.message
                : error instanceof z.ZodError || error instanceof SyntaxError
                  ? 'Некорректное сообщение'
                  : 'Ошибка записи сообщения'
            send(
              client,
              id
                ? { type: 'message:error', id, reason }
                : { type: 'protocol:error', reason },
            )
          }
        })
        send(client, { type: 'connection:ready', userId: session.userId })
      })
    } catch {
      socket.destroy()
    }
  })
  const heartbeat = setInterval(() => {
    for (const [socket, session] of sessions) {
      if (!session.alive || session.expires <= Date.now()) {
        socket.terminate()
        continue
      }
      session.alive = false
      socket.ping()
    }
  }, 30000)
  heartbeat.unref()
  server.once('close', () => {
    clearInterval(heartbeat)
    ws.close()
  })
  return {
    notify,
    publish,
    revoke(digest: string | null) {
      for (const [client, session] of sessions)
        if (session.digest === digest) {
          sessions.delete(client)
          client.terminate()
        }
    },
  }
}
