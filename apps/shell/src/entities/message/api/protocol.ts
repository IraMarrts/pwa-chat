import { events, type ServerEvent } from '@contracts/realtime'

export type { Command, ServerEvent } from '@contracts/realtime'

/** Неизвестный тип, бинарный кадр и повреждённый JSON не меняют состояние сессии. */
export function decodeEvent(data: unknown): ServerEvent | undefined {
  if (typeof data !== 'string') return
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return
  }
  const parsed = events.safeParse(value)
  if (parsed.success) return parsed.data
}
