import { createContext, useContext, useState, type ReactNode } from 'react'

type Drafts = {
  texts: ReadonlyMap<string, string>
  update: (chatId: string, value: string, expected?: string) => void
}
const DraftContext = createContext<Drafts | null>(null)

/** Один экземпляр на авторизованный аккаунт во вкладке, включая переходы в профиль. */
export function DraftsProvider({ children }: { children: ReactNode }) {
  const [texts, setTexts] = useState(() => new Map<string, string>())
  function update(chatId: string, value: string, expected?: string) {
    setTexts((previous) => {
      // Пока IndexedDB записывала отправленный текст, мог появиться новый черновик.
      if (expected !== undefined && previous.get(chatId) !== expected)
        return previous
      const next = new Map(previous)
      if (value) next.set(chatId, value)
      else next.delete(chatId)
      return next
    })
  }
  return <DraftContext value={{ texts, update }}>{children}</DraftContext>
}

export function useDraft(chatId: string) {
  const drafts = useContext(DraftContext)
  if (!drafts) throw new Error('Для черновиков нужен DraftsProvider')
  const text = drafts.texts.get(chatId) ?? ''
  return {
    text,
    setText: (value: string) => drafts.update(chatId, value),
    clearSent: () => drafts.update(chatId, '', text),
  }
}
