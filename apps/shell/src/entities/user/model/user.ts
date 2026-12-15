import type { Account } from '@/shared/model/session'

export { accountSchema, type Account } from '@/shared/model/session'

export interface User {
  name: string
  avatar?: string | null
  handle: string
  color: string
}
/** Преобразует поля аккаунта из API в имя, логин и цвет аватара для интерфейса. */
export const toUser = (account: Account): User => ({
  name: account.displayName,
  handle: account.username,
  avatar: account.avatar,
  color: 'lilac',
})
