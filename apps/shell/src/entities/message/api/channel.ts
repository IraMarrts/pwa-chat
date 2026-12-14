import {
  decodeEvent,
  type Command,
  type ServerEvent,
} from '@/entities/message/api/protocol'

interface ChannelHandlers {
  onEvent: (event: ServerEvent) => void
  onDisconnect: () => void
}

/** Один сокет на активную вкладку. Не передаёт команды и события до рукопожатия. */
export function openChannel({ onEvent, onDisconnect }: ChannelHandlers) {
  let socket: WebSocket | undefined
  let ready = false,
    attempt = 0
  let retry: ReturnType<typeof setTimeout>,
    handshake: ReturnType<typeof setTimeout>
  function suspend() {
    clearTimeout(retry)
    clearTimeout(handshake)
    const previous = socket
    socket = undefined
    ready = false
    previous?.close()
    onDisconnect()
  }
  function connect(event?: Event) {
    if (document.hidden || socket) return
    if (!navigator.onLine && event?.type !== 'session-restored') return
    clearTimeout(retry)
    const url = new URL('/api/events', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const client = new WebSocket(url)
    socket = client
    handshake = setTimeout(() => client.close(), 12000)
    client.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (client !== socket) return
      const event = decodeEvent(data)
      if (!event) return
      if (event.type === 'connection:ready') {
        if (ready) return
        clearTimeout(handshake)
        ready = true
        attempt = 0
      }
      if (ready) onEvent(event)
    }
    client.onclose = () => {
      if (client !== socket) return
      // Код отказа HTTP при upgrade недоступен клиенту WebSocket.
      if (!ready && navigator.onLine && !document.hidden)
        window.dispatchEvent(new Event('session-recheck'))
      suspend()
      if (!document.hidden && navigator.onLine)
        retry = setTimeout(
          connect,
          Math.min(15000, 500 * 2 ** Math.min(attempt++, 5)),
        )
    }
  }
  const visibility = () => (document.hidden ? suspend() : connect())
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', suspend)
  window.addEventListener('pageshow', connect)
  window.addEventListener('offline', suspend)
  window.addEventListener('online', connect)
  window.addEventListener('session-restored', connect)
  retry = setTimeout(connect, 0)
  return {
    send(command: Command) {
      if (!ready || socket?.readyState !== WebSocket.OPEN) return false
      socket.send(JSON.stringify(command))
      return true
    },
    reconnect() {
      socket?.close()
    },
    dispose() {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', connect)
      window.removeEventListener('offline', suspend)
      window.removeEventListener('online', connect)
      window.removeEventListener('session-restored', connect)
      suspend()
    },
  }
}
