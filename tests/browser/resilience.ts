import assert from 'node:assert/strict'
import type { Browser, Page } from 'playwright'
import { register, connected, send, countRows } from './chat'

async function disconnect(page: Page) {
  await page.context().setOffline(true)
  await page.getByText(/Без сети · сообщения/).waitFor()
}

function texts(page: Page) {
  return page.locator('.stream .bubble > span').allTextContents()
}

async function recoverHistory(a: Page, b: Page, path: string) {
  const first = ['Начало', 'Пропуск', 'После сбоя']
  await send(b, first[0])
  await b.locator('.bubble.out').getByText('Прочитано').waitFor()
  await disconnect(a)
  await send(b, first[1])
  const retry = a.getByRole('button', { name: 'Повторить', exact: true })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let attempts = 0
  await a.route(
    path,
    async (route) => {
      if (++attempts === 1) return route.abort('failed')
      await gate
      await route.continue()
    },
    { times: 2 },
  )
  await a.context().setOffline(false)
  await connected(a)
  await retry.waitFor()
  const automatic = a.waitForRequest(
    (req) => new URL(req.url()).pathname === path,
  )
  await send(b, first[2])
  await countRows(a, 2)
  await automatic
  try {
    assert.deepEqual(await texts(a), [first[0], first[2]])
    assert.equal(await a.locator('.chat-row.selected .unread').innerText(), '2')
    assert.equal(
      await b.locator('.bubble.out').getByText('Прочитано').count(),
      1,
    )
  } finally {
    release()
  }
  await countRows(a, 3)
  assert.deepEqual(await texts(a), first)
  await b
    .locator('.bubble.out')
    .filter({ hasText: first[2] })
    .getByText('Прочитано')
    .waitFor()
  await disconnect(a)
  await a.reload({ waitUntil: 'domcontentloaded' })
  await countRows(a, 3)
  assert.deepEqual(await texts(a), first)
  await a.context().setOffline(false)
  await a.reload()
  await connected(a)
  await countRows(a, 3)
  console.log(
    '✓ Автоповтор истории, прочтение после сверки и офлайн-снимок без дублей',
  )

  await disconnect(a)
  await send(b, 'Во время обрыва')
  await a.route(path, (r) => r.fulfill({ status: 503 }))
  await a.context().setOffline(false)
  await connected(a)
  await retry.waitFor()
  await send(b, 'Новое событие')
  await countRows(a, 4)
  await disconnect(a)
  await a.reload({ waitUntil: 'domcontentloaded' })
  await countRows(a, 4)
  assert.deepEqual(await texts(a), [...first, 'Новое событие'])
  await a.context().setOffline(false)
  await a.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await connected(a)
  await retry.waitFor()
  await a.unroute(path)
  await retry.click()
  await countRows(a, 5)
  assert.deepEqual(await texts(a), [
    ...first,
    'Во время обрыва',
    'Новое событие',
  ])
  console.log('✓ Сохранение сообщения WebSocket при 503 и ручная сверка')
}

async function searchBoundary(page: Page) {
  const input = page.getByLabel('Поиск по чатам и сообщениям')
  for (const size of [255, 256, 257]) {
    await input.fill('')
    const query = page.waitForResponse((r) => r.url().includes('/api/chats?q='))
    await input.pressSequentially('я')
    await query
    const response = page.waitForResponse((r) =>
      r.url().includes('/api/chats?q='),
    )
    await page.keyboard.insertText('я'.repeat(size - 1))
    const result = await response
    assert.equal(result.status(), 200)
    const expected = 'я'.repeat(Math.min(size, 256))
    assert.equal(new URL(result.url()).searchParams.get('q'), expected)
    assert.equal(await input.inputValue(), expected)
  }
  await input.fill('')
  console.log(
    '✓ Общий поиск принимает 255 и 256 символов и ограничивает вставку 257-го',
  )
}

async function resumeSession(a: Page, b: Page, path: string) {
  await disconnect(a)
  await send(a, 'После суток')
  const id = await a
    .locator('.stream .bubble.out')
    .getAttribute('data-message-id')
  assert.ok(id)
  await a.clock.setFixedTime(new Date(Date.now() + 25 * 3600000))
  await a.addInitScript(() =>
    window.addEventListener(
      'online',
      (e) => e.stopImmediatePropagation(),
      true,
    ),
  )
  await a.reload({ waitUntil: 'domcontentloaded' })
  await a.locator('.auth form').waitFor()
  const manual = a.getByRole('button', { name: 'Проверить снова' })
  await manual.waitFor()
  assert.equal(await a.locator('.workspace').count(), 0)
  await a.context().setOffline(false)
  const verified = a.waitForResponse((r) => r.url().endsWith('/api/me'))
  await a.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  assert.equal((await verified).status(), 200)
  await connected(a)
  await b.locator('.bubble.in').getByText('После суток').waitFor()
  await a
    .locator('.bubble.out')
    .getByText(/Отправлено|Прочитано/)
    .waitFor()
  const messages: unknown = await (await b.request.get(path)).json()
  assert.ok(Array.isArray(messages))
  assert.equal(
    messages.filter(
      (m: unknown) => m && typeof m === 'object' && 'id' in m && m.id === id,
    ).length,
    1,
  )
  console.log(
    '✓ После 25 часов без online подтверждён владелец, исходный UUID доставлен один раз',
  )
}

async function lateSave(page: Page) {
  const profile = async () => {
    await page.locator('.rail-tabs a[href="#profile"]').click()
    await page.locator('.remote-profile').waitFor()
  }
  await profile()
  const name = page.locator('.remote-profile input:not([type=file])')
  const save = page.getByRole('button', { name: 'Сохранить' })
  await name.fill('Первое имя')
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH')
  await save.click()
  assert.equal((await saved).status(), 200)
  await page.reload()
  await name.waitFor()
  assert.equal(await name.inputValue(), 'Первое имя')
  await page.route('**/api/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue()
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await page.locator('.rail-tabs a[href="#chats"]').click()
    await connected(page)
    await profile()
    await page.getByRole('button', { name: 'Выйти', exact: true }).click()
    await page.locator('.auth form').waitFor()
    await page.context().setOffline(true)
    await route.fulfill({ response })
  })
  await name.fill('Позднее имя')
  await save.click()
  await page.waitForFunction(() => !navigator.onLine)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.auth form').waitFor()
  assert.equal(await page.locator('.workspace').count(), 0)
  console.log(
    '✓ Сохранение имени и выход при задержке PATCH с повторным запуском PWA',
  )
}

export async function resilience(browser: Browser, origin: string) {
  const a = await register(browser, origin, 'irina')
  const b = await register(browser, origin, 'pavel')
  try {
    await a.locator('.new-chat input').fill('pavel')
    await a.locator('.new-chat button').click()
    await a.waitForURL('**/#chat/*')
    await connected(a)
    await connected(b)
    const path = '/api/chats/' + new URL(a.url()).hash.slice(6) + '/messages'
    await recoverHistory(a, b, path)
    await searchBoundary(a)
    await resumeSession(a, b, path)
    await lateSave(b)
  } finally {
    await a.context().close()
    await b.context().close()
  }
}
