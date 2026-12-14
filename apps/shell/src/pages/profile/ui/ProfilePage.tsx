import {
  Component,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import type { ProfilePageProps } from '@contracts/profile'
import { loadProfile } from '@/pages/profile/api/loadProfile'
import { errorText } from '@/shared/lib/errorText'

class ProfileBoundary extends Component<{
  children: ReactNode
  fallback: ReactNode
}> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function ProfileFailure({
  message,
  retry,
  onLogout,
}: {
  message: string
  retry: () => void
  onLogout: ProfilePageProps['onLogout']
}) {
  const [error, setError] = useState('')
  return (
    <main className="empty">
      <a href="#chats">← К чатам</a>
      <p role="alert">{error || message}</p>
      <button onClick={retry}>Повторить</button>
      <button
        onClick={() =>
          void onLogout().catch((e: unknown) => setError(errorText(e)))
        }
      >
        Выйти
      </button>
    </main>
  )
}

/** Сбой remote не размонтирует оболочку, навигацию и активное соединение. */
export function ProfilePage(props: ProfilePageProps) {
  const [Page, setPage] = useState<ComponentType<ProfilePageProps> | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    loadProfile()
      .then((component) => {
        if (active) setPage(() => component)
      })
      .catch(() => {
        if (active) setPage(null)
      })
    return () => {
      active = false
    }
  }, [attempt])
  function retry() {
    setPage(undefined)
    setAttempt((n) => n + 1)
  }
  if (Page === null)
    return (
      <ProfileFailure
        message="Не удалось загрузить профиль. Проверьте соединение."
        retry={retry}
        onLogout={props.onLogout}
      />
    )
  if (!Page)
    return (
      <main className="empty">
        <a href="#chats">← К чатам</a>
        <p role="status">Загрузка профиля…</p>
      </main>
    )
  return (
    <ProfileBoundary
      fallback={
        <ProfileFailure
          message="Не удалось отобразить профиль."
          retry={retry}
          onLogout={props.onLogout}
        />
      }
    >
      <Page {...props} />
    </ProfileBoundary>
  )
}
