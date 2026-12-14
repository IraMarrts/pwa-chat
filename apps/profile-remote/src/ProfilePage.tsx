import { useState } from 'react'
import type { ProfilePageProps } from '@contracts/profile'
import css from './profile.css?inline'

/** Сохраняет квадратную миниатюру JPEG без метаданных оригинала. */
async function thumbnail(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error('Выберите JPEG, PNG или WebP до 8 МБ.')
  const image = await createImageBitmap(file)
  try {
    const size = Math.min(image.width, image.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 112
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Не удалось обработать изображение')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 112, 112)
    context.drawImage(
      image,
      (image.width - size) / 2,
      (image.height - size) / 2,
      size,
      size,
      0,
      0,
      112,
      112,
    )
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    image.close()
  }
}
const describe = (err: unknown) =>
  err instanceof Error ? err.message : 'Не удалось выполнить действие'
/** Настройки профиля. Shell предоставляет авторизованные операции сохранения и выхода. */
export default function ProfilePage({
  account,
  onSave,
  onLogout,
}: ProfilePageProps) {
  const [name, setName] = useState(account.displayName),
    [avatar, setAvatar] = useState(account.avatar)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <main className="remote-profile">
      <style>{css}</style>
      <a href="#chats">← К чатам</a>
      <h1>Мой профиль</h1>
      {avatar ? (
        <img className="profile-avatar" src={avatar} alt="Аватар" />
      ) : (
        <span className="profile-avatar">
          {name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join('')}
        </span>
      )}
      <p>@{account.username}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setError('')
          setBusy(true)
          try {
            await onSave({ displayName: name.trim(), avatar })
            setName(name.trim())
          } catch (err) {
            setError(describe(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy}>
          <label>
            Имя
            <input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Аватар
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                e.target.value = ''
                setBusy(true)
                setError('')
                try {
                  setAvatar(await thumbnail(file))
                } catch (err) {
                  setError(describe(err))
                } finally {
                  setBusy(false)
                }
              }}
            />
          </label>
          {avatar && (
            <button type="button" onClick={() => setAvatar(null)}>
              Удалить аватар
            </button>
          )}
          <button
            disabled={
              !name.trim() ||
              (name === account.displayName && avatar === account.avatar)
            }
          >
            Сохранить
          </button>
        </fieldset>
      </form>
      <button
        className="logout"
        disabled={busy}
        onClick={() => onLogout().catch((err) => setError(describe(err)))}
      >
        Выйти
      </button>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
