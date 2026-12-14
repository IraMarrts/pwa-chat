import process from 'node:process'
import console from 'node:console'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { setTimeout as wait } from 'node:timers/promises'

// Изолированный процесс даёт runtime нативный import() собранного ESM-контейнера.
const { window } = new JSDOM('', { url: 'https://messenger.test' })
Object.assign(globalThis, {
  window,
  document: window.document,
  self: window,
  location: window.location,
})
let configAvailable = false
globalThis.fetch = async (path) => {
  assert.equal(path, '/runtime-config.json')
  return configAvailable
    ? globalThis.Response.json({
        profileRemoteUrl: pathToFileURL(process.argv[2]).href,
      })
    : new globalThis.Response(null, { status: 503 })
}
const { ProfilePage } = await import('@/pages/profile')
const root = createRoot(window.document.body)
const find = (selector) => window.document.querySelector(selector)
async function waitFor(selector) {
  for (let attempt = 0; attempt < 500; attempt++) {
    if (find(selector)) return
    await wait(10)
  }
  assert.fail('Профиль не показал ' + selector)
}
root.render(
  createElement(ProfilePage, {
    account: { username: 'alice', displayName: 'Алиса', avatar: null },
    onSave: async () => {},
    onLogout: async () => {},
  }),
)
await waitFor('[role=alert]')
assert.match(find('[role=alert]').textContent, /загрузить профиль/)
configAvailable = true
find('button').click()
await waitFor('h1')
console.log(
  JSON.stringify({
    heading: find('h1')?.textContent,
    username: find('p')?.textContent,
    displayName: find('input')?.value,
  }),
)
root.unmount()
window.close()
