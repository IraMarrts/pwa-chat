import { once } from 'node:events'
import { createServer, type Server } from 'node:net'
import { cp, mkdtemp, rm, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview, type PreviewServer } from 'vite'
import type { Pool } from 'pg'
import { openDatabase } from '../../server/db'
import { createService } from '../../server/service'

function port(server: Server) {
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Нет локального TCP-порта')
  return address.port
}

async function databasePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const result = port(probe)
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  return result
}

export interface Fixture {
  origin: string
  pool: Pool
  updateWorker: () => Promise<void>
}

export async function withPreview(run: (fixture: Fixture) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), 'pwa-'))
  const output = join(folder, 'shell')
  let db: Awaited<ReturnType<typeof openDatabase>> | undefined
  let api: ReturnType<typeof createService> | undefined
  let shell: PreviewServer | undefined, profile: PreviewServer | undefined
  const options = { host: '127.0.0.1', port: 0, strictPort: true }
  try {
    await cp('apps/shell/dist', output, { recursive: true })
    // Не используем DATABASE_URL и CHAT_DATA_DIR из окружения разработчика.
    db = await openDatabase('', join(folder, 'db'), await databasePort())
    api = createService(db.pool)
    api.listen(0, options.host)
    await once(api, 'listening')
    profile = await preview({
      configFile: 'apps/profile-remote/vite.config.ts',
      preview: options,
    })
    const targets: Record<string, string> = {
      '/api': 'http://127.0.0.1:' + port(api),
      '/profile-remote/': 'http://127.0.0.1:' + port(profile.httpServer),
    }
    shell = await preview({
      configFile: 'vite.config.ts',
      build: { outDir: output },
      preview: options,
      plugins: [
        {
          name: 'browser-test-ports',
          config(config) {
            for (const [path, target] of Object.entries(targets)) {
              const proxy = config.server?.proxy?.[path]
              if (typeof proxy !== 'object')
                throw new Error('Не настроен прокси ' + path)
              proxy.target = target
            }
          },
        },
      ],
    })
    await run({
      origin: 'http://127.0.0.1:' + port(shell.httpServer),
      pool: db.pool,
      updateWorker: () =>
        appendFile(join(output, 'sw.js'), '\n// browser-test version 2\n'),
    })
  } finally {
    await shell?.close()
    await profile?.close()
    api?.closeAllConnections()
    api?.close()
    await db?.close()
    await rm(folder, { recursive: true, force: true })
  }
}
