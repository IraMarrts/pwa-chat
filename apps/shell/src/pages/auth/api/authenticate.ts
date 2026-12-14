import { request } from '@/shared/api/client'
import { accountSchema } from '@/entities/user'

type Credentials = { username: string; password: string; displayName?: string }
export function authenticate(credentials: Credentials) {
  const path =
    credentials.displayName === undefined ? '/auth/login' : '/auth/register'
  return request(path, accountSchema, {
    method: 'POST',
    body: credentials,
    expireOnUnauthorized: false,
  })
}
