import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Pool, PoolClient } from 'pg'

const derive = promisify(scrypt)
/**
 * Хеширует пароль с новой случайной солью.
 * @returns Строка для хранения в БД в формате «соль:ключ scrypt», обе части в hex.
 */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return (
    salt + ':' + ((await derive(password, salt, 64)) as Buffer).toString('hex')
  )
}
/**
 * Проверяет пароль с солью из сохранённой записи и сравнивает ключи за постоянное время.
 * @param stored - Запись, созданная функцией {@link hashPassword}.
 */
export async function matches(password: string, stored: string) {
  const [salt, key] = stored.split(':')
  return timingSafeEqual(
    (await derive(password, salt, 64)) as Buffer,
    Buffer.from(key, 'hex'),
  )
}
/** Вычисляет SHA-256 токена для поиска сессии в базе. */
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex')
/**
 * Извлекает chat_session из заголовка Cookie.
 * @returns Хеш токена или null, если cookie отсутствует либо имеет неверный формат.
 */
export function sessionDigest(cookie = '') {
  const token = cookie.match(
    /(?:^|;\s*)chat_session=([0-9a-f]{64})(?:;|$)/,
  )?.[1]
  return token ? digest(token) : null
}
/**
 * Создаёт сессию пользователя с указанным id и записывает хеш токена.
 * @param db - Пул или клиент текущей транзакции регистрации.
 * @returns Исходный токен для установки в HttpOnly cookie.
 */
export async function createSession(db: Pool | PoolClient, id: string) {
  const token = randomBytes(32).toString('hex')
  await db.query('INSERT INTO sessions(digest,user_id) VALUES($1,$2)', [
    digest(token),
    id,
  ])
  return token
}
export interface AccountRow {
  id: string
  username: string
  avatar: string | null
  displayName: string
}

/** Возвращает публичные поля владельца активной сессии или undefined, если сессия отсутствует либо истекла. */
export async function sessionUser(
  pool: Pool,
  cookie?: string,
): Promise<AccountRow | undefined> {
  const { rows } = await pool.query<AccountRow>(
    'SELECT u.id,u.username,u.avatar,u.display_name AS "displayName" FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.digest=$1 AND expires_at>now()',
    [sessionDigest(cookie)],
  )
  return rows[0]
}
