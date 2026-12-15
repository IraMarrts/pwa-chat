import { chatSearchLimit } from '@contracts/realtime'
import { Icon } from '@/shared/ui/Icon'

/** Передаёт текущую строку поиска в onChange при каждом изменении поля. */
export function Search({
  value,
  onChange,
}: {
  value: string
  onChange: (q: string) => void
}) {
  return (
    <label className="search">
      <Icon name="search" size={18} />
      <input
        aria-label="Поиск по чатам и сообщениям"
        placeholder="Поиск по чатам"
        type="search"
        maxLength={chatSearchLimit}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
