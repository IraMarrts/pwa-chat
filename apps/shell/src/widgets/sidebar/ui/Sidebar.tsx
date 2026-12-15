import { Avatar, type User } from '@/entities/user'
import { Icon } from '@/shared/ui/Icon'

/** Показывает навигацию по чатам и профилю с выделением активного раздела. */
export function Sidebar({ profile, user }: { profile: boolean; user: User }) {
  return (
    <nav className="rail" aria-label="Навигация">
      <a className="logo" href="#chats" aria-label="Web Telegram">
        <Icon name="plane" size={25} />
      </a>
      <div className="rail-tabs">
        <a
          href="#chats"
          className={!profile ? 'active' : ''}
          aria-label="Чаты"
          title="Чаты"
        >
          <Icon name="chat" />
        </a>
        <a
          href="#profile"
          className={profile ? 'active' : ''}
          aria-label="Профиль"
          title="Профиль"
        >
          <Icon name="user" />
        </a>
      </div>
      <a href="#profile" className="self" aria-label="Мой профиль">
        <Avatar user={user} />
      </a>
    </nav>
  )
}
