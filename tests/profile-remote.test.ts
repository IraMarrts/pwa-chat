import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { preview, type PreviewServer } from 'vite'

const run = promisify(execFile)
async function checkProfileProxy(output: string) {
  const remote = await preview({
    configFile: 'apps/profile-remote/vite.config.ts',
    build: { outDir: output },
    preview: { port: 0 },
  })
  let shell: PreviewServer | undefined
  try {
    const address = remote.httpServer.address()
    if (!address || typeof address === 'string')
      throw new Error('Профиль не слушает TCP')
    shell = await preview({
      configFile: 'vite.config.ts',
      preview: { port: 0, host: '127.0.0.1' },
      plugins: [
        {
          name: 'test-profile-port',
          config(config) {
            // Подменяем только порт, сохраняя адрес и правила прокси Shell.
            const route = config.server?.proxy?.['/profile-remote/']
            if (typeof route === 'object' && typeof route.target === 'string') {
              const target = new URL(route.target)
              expect(target.port).toBe(String(remote.config.server.port))
              target.port = String(address.port)
              route.target = target.origin
            }
          },
        },
      ],
    })
    const url = new URL(
      '/profile-remote/remoteEntry.js',
      shell.resolvedUrls!.local[0],
    )
    const response = await fetch(url)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(
      await readFile(join(output, 'remoteEntry.js'), 'utf8'),
    )
  } finally {
    await shell?.close()
    await remote.close()
  }
}
it('повторяет загрузку после ошибки конфигурации и открывает независимо собранный профиль', async () => {
  const output = await mkdtemp(join(tmpdir(), 'messenger-profile-'))
  try {
    const buildEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
    }
    delete buildEnv.VITEST
    await run(
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
        'build',
        '--config',
        'apps/profile-remote/vite.config.ts',
        '--outDir',
        output,
      ],
      { env: buildEnv },
    )
    await checkProfileProxy(output)
    const result = await run(process.execPath, [
      '--import',
      'tsx',
      'tests/render-profile.mjs',
      join(output, 'remoteEntry.js'),
    ])
    expect(JSON.parse(result.stdout)).toEqual({
      heading: 'Мой профиль',
      username: '@alice',
      displayName: 'Алиса',
    })
  } finally {
    await rm(output, { recursive: true, force: true })
  }
}, 30000)
