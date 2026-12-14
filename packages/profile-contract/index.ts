/** Данные и действия, которые Shell передаёт странице профиля версии 1. */
export interface ProfileSettings {
  displayName: string
  avatar: string | null
}
export interface ProfilePageProps {
  account: ProfileSettings & { username: string }
  onSave: (settings: ProfileSettings) => Promise<void>
  onLogout: () => Promise<void>
}
