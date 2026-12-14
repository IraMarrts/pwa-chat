import { z } from 'zod'
import type { ProfileSettings } from '@contracts/profile'
import { request } from '@/shared/api/client'
import { accountSchema } from '@/entities/user/model/user'

export function getAccount(signal: AbortSignal) {
  return request('/me', accountSchema, { signal, expireOnUnauthorized: false })
}
export function updateAccount(settings: ProfileSettings, signal: AbortSignal) {
  return request('/me', accountSchema, {
    method: 'PATCH',
    body: settings,
    signal,
  })
}
export function logout() {
  return request('/auth/logout', z.undefined(), { method: 'POST' })
}
