const formatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
})
/** Форматирует время в миллисекундах от Unix epoch как часы и минуты в локальном часовом поясе. */
export const clockTime = (time: number) => formatter.format(time)

// Метки PostgreSQL приходят в UTC с шестью знаками, локальная очередь использует три.
export function comparePosition(
  at: string,
  id: string,
  otherAt: string,
  otherId: string,
) {
  const delta = Date.parse(at) - Date.parse(otherAt)
  if (delta) return delta
  const micros = (stamp: string) =>
    Number((stamp.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3, 6))
  return (
    micros(at) - micros(otherAt) || (id < otherId ? -1 : id > otherId ? 1 : 0)
  )
}
