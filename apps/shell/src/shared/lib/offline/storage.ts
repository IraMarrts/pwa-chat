import { openDB, type DBSchema } from 'idb'
import { z } from 'zod'
import { activeSession, maxAge, type Account } from '@/shared/model/session'

const legacySchema = z.object({
  account: z.object({ id: z.string().min(1) }),
  outbox: z.array(z.unknown()).optional(),
})
interface OfflineDB extends DBSchema {
  session: {
    key: string
    value: unknown
  }
  outbox: { key: string; value: unknown[] }
  snapshots: { key: string; value: { saved: number; data: unknown } }
}
const open = () =>
  openDB<OfflineDB>('web-telegram-offline', 2, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      const outbox = db.createObjectStore('outbox')
      if (oldVersion === 0) {
        db.createObjectStore('session')
        db.createObjectStore('snapshots')
        return
      }
      // Переносим даже просроченную очередь до первой проверки сессии.
      const session = tx.objectStore('session')
      const previous = await session.get('active')
      const legacy = legacySchema.safeParse(previous)
      if (legacy.success && legacy.data.outbox?.length)
        await outbox.put(legacy.data.outbox, legacy.data.account.id)
      const current = activeSession(previous)
      if (current) await session.put(current, 'active')
      else {
        await session.clear()
        await tx.objectStore('snapshots').clear()
      }
    },
    blocking(_current, _next, event) {
      if (event.target instanceof IDBDatabase) event.target.close()
      connection = undefined
    },
    terminated() {
      connection = undefined
    },
  })
let connection: ReturnType<typeof open> | undefined
function db() {
  return (connection ??= open().catch((error) => {
    connection = undefined
    throw error
  }))
}

/** Привязывает снимки к подтверждённому аккаунту. Смена владельца и очистка выполняются атомарно. */
export async function rememberAccount(
  account: Account | null,
  signal?: AbortSignal,
) {
  const tx = (await db()).transaction(['session', 'snapshots'], 'readwrite')
  const session = tx.objectStore('session')
  const previous = activeSession(await session.get('active'))
  signal?.throwIfAborted()
  if (!account || previous?.account.id !== account.id)
    await tx.objectStore('snapshots').clear()
  const verified = Date.now()
  if (account) await session.put({ account, verified }, 'active')
  else await session.clear()
  await tx.done
  return account ? verified + maxAge : undefined
}

// PATCH меняет только действующую запись. Он не может открыть новую сессию
// после выхода или смены аккаунта в другой вкладке.
export async function updateStoredAccount(
  account: Account,
  signal: AbortSignal,
) {
  const tx = (await db()).transaction('session', 'readwrite')
  const current = activeSession(await tx.store.get('active'))
  signal.throwIfAborted()
  if (current?.account.id !== account.id) return
  await tx.store.put({ ...current, account }, 'active')
  await tx.done
}

/** Только явный выход удаляет неподтверждённые сообщения владельца. */
export async function forgetAccount(owner: string) {
  const tx = (await db()).transaction(
    ['session', 'snapshots', 'outbox'],
    'readwrite',
  )
  const session = tx.objectStore('session')
  const current = activeSession(await session.get('active'))
  if (!current || current.account.id === owner) {
    await session.clear()
    await tx.objectStore('snapshots').clear()
  }
  await tx.objectStore('outbox').delete(owner)
  await tx.done
}

/** Восстанавливает локальный режим чтения в течение суток после последней проверки сессии. */
export async function offlineSession() {
  const tx = (await db()).transaction(['session', 'snapshots'], 'readwrite')
  const previous = activeSession(await tx.objectStore('session').get('active'))
  if (previous)
    return { account: previous.account, expiresAt: previous.verified + maxAge }
  await tx.objectStore('session').clear()
  await tx.objectStore('snapshots').clear()
  await tx.done
  return null
}

/** Проверяет владельца в той же транзакции, что и чтение или запись снимка. */
export async function snapshot(
  owner: string,
  path: string,
  write?: unknown,
  retention?: { prefix: string; limit: number },
) {
  return updateSnapshot(
    owner,
    path,
    write === undefined ? undefined : () => write,
    retention,
  )
}

/** Объединяет параллельные обновления одного снимка в транзакции IndexedDB. */
export async function updateSnapshot(
  owner: string,
  path: string,
  update: ((data: unknown) => unknown) | undefined,
  retention?: { prefix: string; limit: number },
) {
  const tx = (await db()).transaction(['session', 'snapshots'], 'readwrite')
  const session = activeSession(await tx.objectStore('session').get('active'))
  if (session?.account.id !== owner) return
  const store = tx.objectStore('snapshots')
  const current = (await store.get(path))?.data
  if (!update) return current
  await store.put({ data: update(current), saved: Date.now() }, path)
  if (retention) {
    const keys = (await store.getAllKeys()).filter((key) =>
      key.startsWith(retention.prefix),
    )
    if (keys.length > retention.limit) {
      const records = await Promise.all(
        keys.map(async (key) => ({ key, time: (await store.get(key))!.saved })),
      )
      records.sort((a, b) => a.time - b.time)
      for (const record of records.slice(0, keys.length - retention.limit))
        await store.delete(record.key)
    }
  }
  await tx.done
}

/**
 * Изменение очереди и связанного снимка фиксируется одной транзакцией.
 * Операция возвращает исходный массив, если изменение уже применено другой вкладкой.
 */
export async function localOutbox(
  owner: string,
  change?: (records: unknown[]) => unknown[],
  mirror?: { path: string; update: (data: unknown) => unknown },
) {
  const tx = (await db()).transaction(
    ['session', 'outbox', 'snapshots'],
    'readwrite',
  )
  const session = activeSession(await tx.objectStore('session').get('active'))
  if (session?.account.id !== owner)
    throw new Error('Подтвердите аккаунт, чтобы отправлять сообщения.')
  const outbox = tx.objectStore('outbox')
  const previous = (await outbox.get(owner)) ?? []
  if (!Array.isArray(previous))
    throw new Error('Повреждена локальная очередь сообщений.')
  const records = change ? change(previous) : previous
  if (records !== previous) {
    if (mirror) {
      const snapshots = tx.objectStore('snapshots')
      const cached = await snapshots.get(mirror.path)
      if (cached) {
        const data = mirror.update(cached.data)
        await snapshots.put({ saved: Date.now(), data }, mirror.path)
      }
    }
    await outbox.put(records, owner)
  }
  await tx.done
  return records
}
