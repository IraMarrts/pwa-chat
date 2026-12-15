import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { createInstance } from '@module-federation/runtime'
import type { ProfilePageProps } from '@contracts/profile'

const shared = (version: string, lib: () => object) => ({
  version,
  lib,
  shareConfig: { singleton: true, requiredVersion: '^19.1.0' },
})
const host = createInstance({
  name: 'shell',
  remotes: [],
  shared: {
    react: shared(React.version, () => React),
    'react-dom': shared(ReactDOM.version, () => ReactDOM),
  },
})
let loading: Promise<React.ComponentType<ProfilePageProps>> | undefined
/** URL читается из конфигурации развёртывания, общей для всех маршрутов текущего экземпляра Shell. */
export function loadProfile() {
  return (loading ??= (async () => {
    const response = await fetch('/runtime-config.json', { cache: 'no-store' })
    if (!response.ok) throw new Error('Не удалось загрузить конфигурацию')
    const config: unknown = await response.json()
    if (
      !config ||
      typeof config !== 'object' ||
      !('profileRemoteUrl' in config) ||
      typeof config.profileRemoteUrl !== 'string'
    )
      throw new Error('Не задан адрес профиля')
    const entry = new URL(config.profileRemoteUrl, location.origin).href
    host.registerRemotes([{ name: 'profile', entry, type: 'module' }], {
      force: true,
    })
    const module = await host.loadRemote<{
      default: React.ComponentType<ProfilePageProps>
    }>('profile/ProfilePage')
    if (!module?.default) throw new Error('Модуль профиля недоступен')
    return module.default
  })().catch((error) => {
    loading = undefined
    throw error
  }))
}
