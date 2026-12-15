import { useCallback, useEffect, useRef } from 'react'

export function useTyping(
  connected: boolean,
  onTyping: (active: boolean) => void,
) {
  const lastSignal = useRef<number | null>(null)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stopTyping = useCallback(() => {
    clearTimeout(idle.current)
    if (lastSignal.current !== null) {
      lastSignal.current = null
      onTyping(false)
    }
  }, [onTyping])
  useEffect(() => stopTyping, [connected, stopTyping])
  /** Продлевает статус при вводе и снимает его после двух секунд тишины. */
  function updateTyping(value: string) {
    if (!connected || !value.trim()) {
      stopTyping()
      return
    }
    const now = performance.now()
    if (lastSignal.current === null || now - lastSignal.current >= 1000) {
      onTyping(true)
      lastSignal.current = now
    }
    clearTimeout(idle.current)
    idle.current = setTimeout(stopTyping, 2000)
  }
  return { updateTyping, stopTyping }
}
