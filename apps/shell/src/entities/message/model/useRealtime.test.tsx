// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useRealtime } from '@/entities/message'

function Subscriber() {
  useRealtime('test-user')
  return null
}

it('открывает один сокет после проверочного размонтирования StrictMode', async () => {
  const close = vi.fn()
  const opened: URL[] = []
  class Socket {
    constructor(url: URL) {
      opened.push(url)
    }
    close = close
  }
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <Subscriber />
        </StrictMode>,
      ),
    )
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    expect(opened[0].pathname).toBe('/api/events')
    expect(close).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
  expect(close).toHaveBeenCalledTimes(1)
})
