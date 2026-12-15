import { useSyncExternalStore } from 'react'
import { useSession } from '@/app/model/useSession'
import { toUser, type Account } from '@/entities/user'
import type { ProfilePageProps } from '@contracts/profile'
import { DraftsProvider } from '@/features/send-message'
import { useRealtime } from '@/entities/message'
import { ChatsPage } from '@/pages/chats'
import { ProfilePage } from '@/pages/profile'
import { AuthPage } from '@/pages/auth'
import { Sidebar } from '@/widgets/sidebar'

/** Подписывает маршрутизатор на изменения фрагмента URL и возвращает функцию отписки. */
function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}
/** Восстанавливает аккаунт по сессии и выбирает экран входа, чатов или профиля по состоянию аккаунта и фрагменту URL. */
export function App() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '',
  )
  const {
    account,
    draftOwner,
    unavailable,
    error,
    notice,
    retry,
    acceptAccount,
    save,
    signOut,
  } = useSession()
  const recovery = unavailable && (
    <div className="pwa-status" role="status">
      Не удалось проверить сессию.{' '}
      <button onClick={retry}>Проверить снова</button>
    </div>
  )
  if (account === null)
    return (
      <>
        {recovery}
        {notice && <p role="alert">{notice}</p>}
        <AuthPage
          onAuth={async (user) => {
            window.location.hash = 'chats'
            await acceptAccount(user)
          }}
        />
      </>
    )
  return (
    <DraftsProvider key={account?.id ?? draftOwner}>
      {recovery}
      {account === undefined ? (
        <main className="empty">
          {error ? (
            <>
              {error} <button onClick={retry}>Повторить</button>
            </>
          ) : (
            'Загрузка…'
          )}
        </main>
      ) : (
        <AuthenticatedApp
          account={account}
          hash={hash}
          onSave={save}
          onLogout={async () => {
            if (await signOut((warning) => window.confirm(warning)))
              window.location.hash = 'chats'
          }}
        />
      )}
    </DraftsProvider>
  )
}
function AuthenticatedApp({
  account,
  hash,
  onSave,
  onLogout,
}: {
  account: Account
  hash: string
} & Pick<ProfilePageProps, 'onSave' | 'onLogout'>) {
  const realtime = useRealtime(account.id)
  const user = toUser(account)
  return (
    <div className="workspace">
      <Sidebar user={user} profile={hash === '#profile'} />
      {hash === '#profile' ? (
        <ProfilePage
          account={{ ...account, avatar: account.avatar ?? null }}
          onSave={onSave}
          onLogout={onLogout}
        />
      ) : (
        <ChatsPage
          key={account.id}
          self={account.id}
          realtime={realtime}
          id={hash.startsWith('#chat/') ? hash.slice(6) : undefined}
        />
      )}
    </div>
  )
}
