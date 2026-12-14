import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve, join } from 'node:path'
import { Pool, type PoolClient } from 'pg'
import EmbeddedPostgres from 'embedded-postgres'

/**
 * Открывает пул PostgreSQL и применяет схему мессенджера.
 * @param connectionString - Строка подключения. При пустом значении запускается локальный PostgreSQL.
 * @param directory - Каталог постоянных данных локального экземпляра.
 * @param port - TCP-порт локального PostgreSQL.
 * @returns Пул и функция close для освобождения ресурсов.
 */
export async function openDatabase(
  connectionString = process.env.DATABASE_URL,
  directory = process.env.CHAT_DATA_DIR ?? '.chat-data',
  port = Number(process.env.CHAT_DB_PORT ?? 55432),
) {
  let local: EmbeddedPostgres | undefined
  if (!connectionString) {
    const root = resolve(directory)
    await mkdir(root, { recursive: true, mode: 0o700 })
    const secret = join(root, 'password')
    if (!existsSync(secret))
      await writeFile(secret, randomBytes(32).toString('hex'), {
        mode: 0o600,
        flag: 'wx',
      })
    const password = await readFile(secret, 'utf8')
    const databaseDir = join(root, 'postgres')
    local = new EmbeddedPostgres({
      databaseDir,
      user: 'messenger',
      password,
      port,
      persistent: true,
      authMethod: 'scram-sha-256',
      postgresFlags: ['-h', '127.0.0.1', '-k', root],
    })
    if (!existsSync(join(databaseDir, 'PG_VERSION'))) await local.initialise()
    await local.start()
    connectionString =
      'postgresql://messenger:' + password + '@127.0.0.1:' + port + '/postgres'
  }
  const pool = new Pool({
    connectionString,
    options: '-c search_path=messenger,pg_catalog',
  })
  /** Закрывает пул и останавливает локальный PostgreSQL, если его запустила эта функция. */
  const close = async () => {
    await pool.end()
    await local?.stop()
  }
  try {
    await pool.query(
      await readFile(new URL('./schema.sql', import.meta.url), 'utf8'),
    )
  } catch (e) {
    await close()
    throw e
  }
  return { pool, close }
}

/**
 * Выполняет операцию в транзакции на одном соединении и освобождает его после завершения.
 * @param fn - Операция, которая выполняет все свои запросы через переданный клиент.
 * @returns Результат операции после успешного COMMIT.
 * @throws При ошибке операции выполняет ROLLBACK и передаёт ошибку вызывающему коду.
 */
export async function transaction<T>(
  pool: Pool,
  fn: (c: PoolClient) => Promise<T>,
) {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const value = await fn(c)
    await c.query('COMMIT')
    return value
  } catch (e) {
    await c.query('ROLLBACK')
    throw e
  } finally {
    c.release()
  }
}
