import { useEffect, useState } from 'react'
import { useOnline } from '@/shared/lib/useOnline'

/** Предлагает активировать ожидающую версию и перезагружает вкладку только после смены контроллера. */
export function PwaStatus() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const online = useOnline()
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    let active = true,
      registration: ServiceWorkerRegistration | undefined
    function inspect() {
      if (!active || !registration) return
      if (registration.waiting && sw.controller)
        setWaiting(registration.waiting)
      else setWaiting(null)
      const installing = registration.installing
      if (installing) installing.addEventListener('statechange', onState)
    }
    function onState(event: Event) {
      const installing = event.target as ServiceWorker
      if (
        installing.state === 'installed' ||
        installing.state === 'redundant'
      ) {
        installing.removeEventListener('statechange', onState)
        inspect()
      }
    }
    function check() {
      if (!document.hidden && navigator.onLine)
        void registration?.update().catch(() => {})
    }
    sw.register('/sw.js')
      .then((reg) => {
        if (!active) return
        registration = reg
        reg.addEventListener('updatefound', inspect)
        inspect()
      })
      .catch((error) =>
        console.warn('Не удалось зарегистрировать Service Worker', error),
      )
    document.addEventListener('visibilitychange', check)
    return () => {
      active = false
      registration?.removeEventListener('updatefound', inspect)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return (
    <>
      {!online && (
        <div className="pwa-status" role="status">
          Без сети · сообщения сохраняются на устройстве
        </div>
      )}
      {waiting && (
        <div className="pwa-status" role="status">
          Доступна новая версия.{' '}
          <button
            onClick={() => {
              navigator.serviceWorker.addEventListener(
                'controllerchange',
                () => location.reload(),
                { once: true },
              )
              waiting.postMessage({ type: 'SKIP_WAITING' })
            }}
          >
            Обновить приложение
          </button>
        </div>
      )}
    </>
  )
}
