import { useState } from 'react'
import { authenticate } from '@/pages/auth/api/authenticate'
import { errorText } from '@/shared/lib/errorText'
import type { Account } from '@/entities/user'
import { Icon } from '@/shared/ui/Icon'

/** Отправляет форму входа или регистрации и передаёт полученный аккаунт в onAuth. */
export function AuthPage({
  onAuth,
}: {
  onAuth: (user: Account) => void | Promise<void>
}) {
  const [register, setRegister] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <main className="auth">
      <section>
        <div className="logo">
          <Icon name="plane" />
        </div>
        <h1>{register ? 'Создать аккаунт' : 'Вход в Web Telegram'}</h1>
        <form
          key={String(register)}
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            setBusy(true)
            setError('')
            try {
              await onAuth(
                await authenticate({
                  username: String(data.get('username') ?? ''),
                  password: String(data.get('password') ?? ''),
                  displayName: register
                    ? String(data.get('displayName') ?? '')
                    : undefined,
                }),
              )
            } catch (err) {
              setError(errorText(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Имя пользователя
            <input
              name="username"
              required
              pattern="[A-Za-z0-9_]{3,32}"
              title="3–32 латинских буквы, цифры или подчёркивания"
              autoComplete="username"
            />
          </label>
          {register && (
            <label>
              Отображаемое имя
              <input
                name="displayName"
                required
                maxLength={60}
                autoComplete="nickname"
              />
            </label>
          )}
          <label>
            Пароль
            <input
              name="password"
              required
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>
            {register ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </form>
        <button
          className="link-button"
          disabled={busy}
          onClick={() => {
            setRegister(!register)
            setError('')
          }}
        >
          {register ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт'}
        </button>
      </section>
    </main>
  )
}
