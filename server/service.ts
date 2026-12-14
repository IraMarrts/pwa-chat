import express, { type ErrorRequestHandler, type Response } from 'express'
import { createServer } from 'node:http'
import {
  attachRealtime,
  validOrigin,
  messageFields,
  messageBody,
  type MessageRow,
} from './realtime'
import { z } from 'zod'
import {
  chatSearchLimit,
  historyPageSize,
  searchPageSize,
  type Inbox,
  type ReadPosition,
} from '@contracts/realtime'
import type { Pool } from 'pg'
import {
  type AccountRow,
  createSession,
  hashPassword,
  matches,
  sessionDigest,
  sessionUser,
} from './auth'
import { transaction } from './db'

type AuthResponse = Response<unknown, { user: AccountRow }>
type ChatRow = Omit<AccountRow, 'id'> & {
  id: string
  type: 'direct'
  createdAt: Date
  peerId: string
  preview: string | null
  previewAt: string | null
  previewId: string | null
  previewSenderId: string | null
  inbox: Inbox
  peerRead: ReadPosition | null
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,32}$/)
const displayName = z.string().trim().min(1).max(60)
const credentials = z.strictObject({
  username,
  password: z.string().min(8).max(128),
})
const register = credentials.extend({ displayName })
const profileFields = 'id,username,avatar,display_name AS "displayName"'
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure:
    process.env.COOKIE_SECURE === undefined
      ? process.env.NODE_ENV === 'production'
      : process.env.COOKIE_SECURE !== 'false',
  path: '/',
}
/** Создаёт HTTP-сервер с REST API и каналом WebSocket. Переданный пул должен быть подключён к схеме messenger. Вызывающий код управляет портом и временем жизни сервера. */
export function createService(pool: Pool) {
  const app = express()
  const server = createServer(app)
  const realtime = attachRealtime(server, pool)
  app.disable('x-powered-by')
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (!validOrigin(req.headers.origin, req.headers.host))
        throw new HttpError(403, 'Запрос отклонён')
      next()
    },
    express.json({ limit: '32kb' }),
  )
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1 FROM chat_members LIMIT 1')
      res.json({ ready: true })
    } catch {
      res.status(503).json({ ready: false })
    }
  })
  app.post('/api/auth/register', async (req, res) => {
    const input = register.parse(req.body)
    const hash = await hashPassword(input.password)
    const { user, token } = await transaction(pool, async (c) => {
      const { rows } = await c.query<AccountRow>(
        'INSERT INTO users(username,display_name,password_hash) VALUES($1,$2,$3) ON CONFLICT(username) DO NOTHING RETURNING ' +
          profileFields,
        [input.username, input.displayName, hash],
      )
      if (!rows.length) throw new HttpError(409, 'Имя пользователя занято')
      return { user: rows[0], token: await createSession(c, rows[0].id) }
    })
    res
      .cookie('chat_session', token, { ...cookieOptions, maxAge: 604800000 })
      .status(201)
      .json(user)
  })
  app.post('/api/auth/login', async (req, res) => {
    const input = credentials.parse(req.body)
    const { rows } = await pool.query<AccountRow & { password_hash: string }>(
      'SELECT ' + profileFields + ',password_hash FROM users WHERE username=$1',
      [input.username],
    )
    const account = rows[0]
    if (!account || !(await matches(input.password, account.password_hash)))
      throw new HttpError(401, 'Неверное имя пользователя или пароль')
    const token = await createSession(pool, account.id)
    res
      .cookie('chat_session', token, { ...cookieOptions, maxAge: 604800000 })
      .json({
        id: account.id,
        username: account.username,
        displayName: account.displayName,
        avatar: account.avatar,
      })
  })
  app.use('/api', async (req, res: AuthResponse, next) => {
    const user = await sessionUser(pool, req.headers.cookie)
    if (!user) throw new HttpError(401, 'Войдите в аккаунт')
    res.locals.user = user
    next()
  })
  app.post('/api/auth/logout', async (req, res: AuthResponse) => {
    const digest = sessionDigest(req.headers.cookie)
    await pool.query('DELETE FROM sessions WHERE digest=$1', [digest])
    realtime.revoke(digest)
    res.clearCookie('chat_session', cookieOptions).sendStatus(204)
  })
  app.get('/api/me', (_req, res: AuthResponse) => res.json(res.locals.user))
  app.patch('/api/me', async (req, res: AuthResponse) => {
    const input = z
      .strictObject({
        displayName,
        avatar: z
          .string()
          .max(25000)
          .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
          .nullable()
          .optional(),
      })
      .parse(req.body)
    const { rows } = await pool.query<AccountRow>(
      'UPDATE users SET display_name=$2, avatar=CASE WHEN $3 THEN $4 ELSE avatar END WHERE id=$1 RETURNING ' +
        profileFields,
      [
        res.locals.user.id,
        input.displayName,
        input.avatar !== undefined,
        input.avatar ?? null,
      ],
    )
    res.json(rows[0])
  })
  app.get('/api/users/:username', async (req, res: AuthResponse) => {
    const { rows } = await pool.query<AccountRow>(
      'SELECT ' + profileFields + ' FROM users WHERE username=$1',
      [username.parse(req.params.username)],
    )
    if (!rows.length) throw new HttpError(404, 'Пользователь не найден')
    res.json(rows[0])
  })
  app.post('/api/chats', async (req, res: AuthResponse) => {
    const input = z.strictObject({ username }).parse(req.body)
    const self: string = res.locals.user.id
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE username=$1',
      [input.username],
    )
    const peer = rows[0]?.id
    if (!peer) throw new HttpError(404, 'Пользователь не найден')
    if (peer === self) throw new HttpError(400, 'Введите имя собеседника')
    const id = await transaction(pool, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        'INSERT INTO chats(pair) VALUES($1) ON CONFLICT(pair) DO UPDATE SET pair=excluded.pair RETURNING id',
        [[self, peer].sort().join(':')],
      )
      const id = rows[0].id
      await c.query(
        'INSERT INTO chat_members(chat_id,user_id) VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING',
        [id, self, peer],
      )
      return id
    })
    realtime.notify([self, peer], { type: 'chats:changed' })
    res.json({ id })
  })
  app.get('/api/chats', async (req, res: AuthResponse) => {
    const q = z
      .string()
      .trim()
      .max(chatSearchLimit)
      .parse(req.query.q ?? '')
    const { rows } = await pool.query<ChatRow>(
      `SELECT mine.inbox,other.inbox->'through' AS "peerRead", c.id,c.type,c.created_at AS "createdAt",u.id AS "peerId",u.username,u.avatar,u.display_name AS "displayName", last.text AS preview,to_char(last.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "previewAt",last.id AS "previewId",last.sender_id AS "previewSenderId"
   FROM inboxes mine JOIN chats c ON c.id=mine.chat_id JOIN inboxes other ON other.chat_id=c.id AND other.user_id<>mine.user_id JOIN users u ON u.id=other.user_id
   LEFT JOIN LATERAL (SELECT id,text,created_at,sender_id FROM messages WHERE chat_id=c.id AND (strpos(lower(u.display_name),lower($2))>0 OR strpos(u.username,lower($2))>0 OR strpos(lower(text),lower($2))>0 OR $2='') ORDER BY created_at DESC,id DESC LIMIT 1) last ON true
   WHERE mine.user_id=$1 AND ($2='' OR strpos(lower(u.display_name),lower($2))>0 OR strpos(u.username,lower($2))>0 OR last.text IS NOT NULL)
   ORDER BY coalesce(last.created_at,c.created_at) DESC,c.id`,
      [res.locals.user.id, q],
    )
    res.json(rows)
  })
  app.get('/api/chats/:id/messages', async (req, res: AuthResponse) => {
    const id = z.uuid().parse(req.params.id)
    const members = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM chat_members WHERE chat_id=$1',
      [id],
    )
    const ids = members.rows.map((r) => r.user_id)
    if (!ids.includes(res.locals.user.id))
      throw new HttpError(404, 'Чат не найден')
    if (req.query.q !== undefined) {
      const { q, page } = z
        .strictObject({
          q: z.string().trim().min(1).max(4000),
          page: z
            .string()
            .regex(/^\d{1,8}$/)
            .default('0')
            .transform(Number),
        })
        .parse(req.query)
      const { rows } = await pool.query<{
        messages: MessageRow[]
        total: number
      }>(
        `WITH matches AS (
           SELECT id,created_at FROM messages
           WHERE chat_id=$1 AND strpos(lower(text),lower($2))>0
         ), hits AS (
           SELECT ${messageFields} FROM messages
           WHERE id IN (SELECT id FROM matches ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4)
         )
         SELECT (SELECT count(*)::int FROM matches) AS total,
           coalesce(json_agg(hits ORDER BY "createdAt" DESC,id DESC),'[]') AS messages FROM hits`,
        [id, q, searchPageSize, page * searchPageSize],
      )
      res.json(rows[0])
      return
    }

    const { limit, before } = z
      .strictObject({
        limit: z
          .string()
          .regex(/^\d{1,3}$/)
          .transform(Number)
          .pipe(z.int().min(1).max(historyPageSize))
          .optional(),
        before: z
          .string()
          .transform((value) => value.split(','))
          .pipe(z.tuple([z.iso.datetime({ precision: 6 }), z.uuid()]))
          .optional(),
      })
      .parse(req.query)
    const size = limit ?? historyPageSize
    const { rows } = await pool.query<MessageRow>(
      `SELECT ${messageFields} FROM messages WHERE chat_id=$1
       ${before ? 'AND (created_at,id) < ($3::timestamptz,$4::uuid)' : ''}
       ORDER BY created_at DESC,id DESC LIMIT $2`,
      [id, size + 1, ...(before ?? [])],
    )
    res.set('X-Has-More', String(rows.length > size))
    res.json(rows.slice(0, size).reverse())
  })
  app.post('/api/chats/:id/messages', async (req, res: AuthResponse) => {
    const input = messageBody.parse(req.body)
    const chatId = z.uuid().parse(req.params.id)
    res
      .status(201)
      .json(
        await realtime.publish(
          res.locals.user.id,
          chatId,
          input.text,
          input.id,
        ),
      )
  })
  /** Преобразует ошибки в HTTP-ответы. При серверной ошибке клиент получает общее сообщение. */
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) return next(error)
    const status =
      error instanceof z.ZodError
        ? 400
        : error instanceof Error &&
            'status' in error &&
            typeof error.status === 'number' &&
            Number.isInteger(error.status) &&
            error.status >= 400 &&
            error.status <= 599
          ? error.status
          : 500
    if (status >= 500)
      console.error(error instanceof Error ? error.message : 'Ошибка сервера')
    res.status(status).json({
      error:
        error instanceof HttpError
          ? error.message
          : status < 500
            ? 'Проверьте введённые данные'
            : 'Ошибка сервера',
    })
  }
  app.use(errors)
  return server
}
