import type { User } from '@/entities/user/model/user'

/** Показывает инициалы из первых двух слов имени на фоне цвета пользователя. */
export function Avatar({ user }: { user: User }) {
  if (user.avatar) return <img className="avatar" alt="" src={user.avatar} />
  return (
    <span aria-hidden="true" className={'avatar ' + user.color}>
      {user.name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')}
    </span>
  )
}
