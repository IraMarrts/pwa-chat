// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ProfilePage } from '@/pages/profile'

const loadRemote = vi.hoisted(() => vi.fn())
vi.mock('@module-federation/runtime', () => ({
  createInstance: () => ({ registerRemotes: vi.fn(), loadRemote }),
}))

it('изолирует ошибки загрузки и рендера профиля, сохраняя навигацию и возможность повтора', async () => {
  let crashes = true
  function Remote() {
    if (crashes) throw new Error('Сбой рендера')
    return <h1>Профиль восстановлен</h1>
  }
  loadRemote
    .mockRejectedValueOnce(new Error('Сбой загрузки'))
    .mockResolvedValue({ default: Remote })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () =>
    Response.json({ profileRemoteUrl: '/profile-remote/remoteEntry.js' }),
  )
  const container = document.createElement('div')
  const root = createRoot(container, { onCaughtError: vi.fn() })
  const retry = () =>
    act(async () => container.querySelector('button')!.click())
  try {
    await act(async () =>
      root.render(
        <ProfilePage
          account={{ username: 'alice', displayName: 'Алиса', avatar: null }}
          onSave={vi.fn()}
          onLogout={vi.fn()}
        />,
      ),
    )
    expect(container.textContent).toContain('Не удалось загрузить профиль')
    await retry()
    expect(container.textContent).toContain('Не удалось отобразить профиль')
    expect(container.querySelector('a')?.hash).toBe('#chats')
    crashes = false
    await retry()
    expect(container.textContent).toContain('Профиль восстановлен')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
