import type { Pool, PoolClient } from 'pg'
import type { Inbox } from '@contracts/realtime'
import { transaction } from './db'

export function participants(client: PoolClient, chatId: string) {
  return client
    .query<{ userId: string; inbox: Inbox }>(
      'SELECT user_id AS "userId",inbox FROM inboxes WHERE chat_id=$1',
      [chatId],
    )
    .then((result) => result.rows)
}

/** Позицию и автора берём из БД. Блокировка сериализует отметки разных устройств и новые сообщения. */
export function markRead(
  pool: Pool,
  owner: string,
  chatId: string,
  messageId: string,
) {
  return transaction(pool, async (client) => {
    const member = await client.query(
      'SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2 FOR NO KEY UPDATE',
      [chatId, owner],
    )
    if (!member.rowCount) return
    const result = await client.query(
      `UPDATE chat_members AS member
       SET read_at=target.created_at,read_id=target.id,inbox_version=inbox_version+1,
         unread_count=(SELECT count(*) FROM messages newer
           WHERE newer.chat_id=$1 AND newer.sender_id<>$2
             AND (newer.created_at,newer.id)>(target.created_at,target.id))
       FROM messages target
       WHERE member.chat_id=$1 AND member.user_id=$2
         AND target.chat_id=$1 AND target.id=$3 AND target.sender_id<>$2
         AND (member.read_id IS NULL OR (target.created_at,target.id)>(member.read_at,member.read_id))`,
      [chatId, owner, messageId],
    )
    if (!result.rowCount) return
    return participants(client, chatId)
  })
}
