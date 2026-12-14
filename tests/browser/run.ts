import assert from 'node:assert/strict'
import { chromium, devices, type Page, type Browser } from 'playwright'
import { withPreview, type Fixture } from './preview'

import { register, connected, send, countRows } from './chat'
import { resilience } from './resilience'

async function history(a: Page, b: Page, chatId: string, { pool }: Fixture) {
  await pool.query(
    `INSERT INTO messages(chat_id,sender_id,text,created_at)
    SELECT $1,u.id,CASE WHEN n=1 THEN 'Скрытый результат' ELSE 'История '||n END,
    '2025-01-01'::timestamptz+n*interval '1 microsecond'
    FROM generate_series(1,10000) n CROSS JOIN users u WHERE u.username='bob'`,
    [chatId],
  )
  await a.reload()
  await connected(a)
  await countRows(a, 100)
  await a.getByRole('button', { name: 'Поиск в переписке' }).click()
  await a.getByLabel('Текст сообщения').fill('скрытый')
  await a.locator('.history-matches').getByText('Скрытый результат').waitFor()
  await a.getByLabel('Только загруженные сообщения').check()
  await a.getByText('Совпадений нет').waitFor()
  await a.getByRole('button', { name: 'Закрыть' }).click()
  let lists = 0
  a.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/chats' && req.method() === 'GET')
      lists++
  })
  const stream = a.locator('.stream')
  await stream.evaluate((el) => {
    el.scrollTop = 0
  })
  await a.waitForFunction(
    () => document.querySelector('.stream')?.scrollTop === 0,
  )
  const marker = a.locator('.stream').getByText('История 9901', { exact: true })
  const y = async () => marker.evaluate((el) => el.getBoundingClientRect().top)
  const start = await y()
  const path = '/api/chats/' + chatId + '/messages'
  // Откладываем ответ предыдущей страницы до прихода нового сообщения.
  let resume!: () => void
  const release = new Promise<void>((resolve) => {
    resume = resolve
  })
  await a.route(
    '**/messages?before=*',
    async (route) => {
      await release
      await route.continue()
    },
    { times: 1 },
  )
  const requesting = a.waitForRequest((req) =>
    req.url().includes('messages?before='),
  )
  await a.locator('.earlier').click()
  await requesting
  await send(b, 'Параллельное сообщение')
  await countRows(a, 101)
  resume()
  await countRows(a, 201)
  assert(Math.abs((await y()) - start) < 2, 'Сместилась позиция при подгрузке')
  for (let n = 0; n < 100; n++) {
    const response = await b.request.post(path, {
      data: { text: 'Серия ' + n },
    })
    assert.equal(response.status(), 201)
  }
  await countRows(a, 301)
  await a
    .locator('.chat-row.selected')
    .getByText('Серия 99', { exact: true })
    .waitFor()
  assert.equal(lists, 0)
  assert(Math.abs((await y()) - start) < 2, 'Лента прыгнула вниз')
  await a.context().setOffline(true)
  await a.getByText(/Без сети · сообщения/).waitFor()
  await pool.query(
    `INSERT INTO messages(chat_id,sender_id,text)
    SELECT $1,u.id,'Пропуск '||n FROM generate_series(1,215) n CROSS JOIN users u WHERE u.username='bob'`,
    [chatId],
  )
  await a.context().setOffline(false)
  await connected(a)
  await countRows(a, 516)
  const ids = await a
    .locator('.stream .bubble')
    .evaluateAll((nodes) =>
      nodes.map((el) => el.getAttribute('data-message-id')),
    )
  assert.equal(new Set(ids).size, 516)
  assert.equal(
    await a.locator('.stream .bubble').filter({ hasText: 'Пропуск ' }).count(),
    215,
  )
  console.log(
    '✓ 10 000 сообщений, поиск, позиция чтения, 100 событий без GET списка и восстановление 215 сообщений',
  )
}

async function offline(a: Page, b: Page, chatId: string, fixture: Fixture) {
  const third = await a
    .context()
    .browser()!
    .newContext({ baseURL: fixture.origin })
  try {
    assert.equal(
      (
        await third.request.post('/api/auth/register', {
          data: {
            username: 'carol',
            displayName: 'carol',
            password: 'browser-test-password',
          },
        })
      ).status(),
      201,
    )
    assert.equal(
      (
        await third.request.post('/api/chats', { data: { username: 'alice' } })
      ).status(),
      200,
    )
  } finally {
    await third.close()
  }
  const unseen = a.locator('.chat-row').filter({ hasText: 'carol' })
  await unseen.waitFor()
  await a.locator('.rail-tabs a[href="#profile"]').click()
  await a.getByText('Мой профиль', { exact: true }).first().waitFor()
  await a.goto('/#chat/' + chatId)
  await connected(a)
  await countRows(a, 100)
  await a.context().setOffline(true)
  await a.getByText(/Без сети · сообщения/).waitFor()
  await unseen.click()
  await a.getByText(/История этого чата ещё не сохранена/).waitFor()
  await a.locator('.chat-row').filter({ hasText: 'bob' }).click()
  await countRows(a, 100)
  await a.getByRole('button', { name: 'Поиск в переписке' }).click()
  await a.getByText(/поиск только по загруженным/).waitFor()
  await a.getByLabel('Текст сообщения').fill('Пропуск')
  await a.locator('.history-matches .bubble').first().waitFor()
  await a.getByRole('button', { name: 'Закрыть' }).click()
  await send(a, 'Из офлайна')
  await a.reload({ waitUntil: 'domcontentloaded' })
  await a.locator('.bubble.out').filter({ hasText: 'Из офлайна' }).waitFor()
  await a.locator('.rail-tabs a[href="#profile"]').click()
  await a.reload({ waitUntil: 'domcontentloaded' })
  await a.getByText('Мой профиль', { exact: true }).first().waitFor()
  await a.goto('/#chat/' + chatId)
  await a.context().setOffline(false)
  await connected(a)
  await b.locator('.bubble.in').filter({ hasText: 'Из офлайна' }).waitFor()
  await a
    .locator('.bubble.out')
    .filter({ hasText: 'Из офлайна' })
    .getByText(/Отправлено|Прочитано/)
    .waitFor()
  const { rows } = await fixture.pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM messages WHERE chat_id=$1 AND text='Из офлайна'",
    [chatId],
  )
  assert.equal(rows[0].count, 1)
  console.log(
    '✓ Первый офлайн-вход в непросмотренный чат, поиск Worker, повторный запуск с профилем и доставка очереди',
  )
  await fixture.updateWorker()
  await a.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update()
  })
  await Promise.all([
    a.waitForEvent('load'),
    a.getByRole('button', { name: 'Обновить приложение' }).click(),
  ])
  await connected(a)
  await a.waitForFunction(
    async () =>
      !!navigator.serviceWorker.controller &&
      !(await navigator.serviceWorker.ready).waiting,
  )
  console.log('✓ Обновление Service Worker по подтверждению')
}

async function mobile(a: Page, b: Page, fixture: Fixture) {
  const browser = a.context().browser()!
  const storageState = await a.context().storageState()
  for (const device of ['Pixel 7', 'iPhone 13']) {
    const context = await browser.newContext({
      ...devices[device],
      baseURL: fixture.origin,
      storageState,
    })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      await page.goto('/#chats')
      await page.locator('.chat-row').filter({ hasText: 'bob' }).tap()
      await connected(page)
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      )
      await countRows(page, 100)
      await page.evaluate(() => {
        window.dispatchEvent(
          new PageTransitionEvent('pagehide', { persisted: true }),
        )
      })
      await page.getByText(/Соединение прервано/).waitFor()
      const text = 'Возврат ' + device
      await send(b, text)
      await page.evaluate(() => {
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        )
      })
      await connected(page)
      await page.locator('.bubble.in').filter({ hasText: text }).waitFor()
      await context.setOffline(true)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.locator('.bubble.in').filter({ hasText: text }).waitFor()
      await page.getByLabel('Назад к чатам').tap()
      await page.locator('.list-heading').waitFor()
      console.log(
        '✓ Chromium, эмуляция ' + device + ', возврат в чат и запуск без сети',
      )
    } finally {
      await context.close()
    }
  }
}

await withPreview(async (fixture) => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
  })
  try {
    const a = await register(browser, fixture.origin, 'alice')
    const b = await register(browser, fixture.origin, 'bob')
    await a.locator('.new-chat input').fill('bob')
    await a.locator('.new-chat button').click()
    await a.waitForURL('**/#chat/*')
    await connected(a)
    await connected(b)
    const chatId = new URL(a.url()).hash.slice(6)
    await history(a, b, chatId, fixture)
    await offline(a, b, chatId, fixture)
    await mobile(a, b, fixture)
    await receipts(a, b, fixture)
    await stabilization(browser, fixture.origin)
    await resilience(browser, fixture.origin)
  } finally {
    await browser.close()
  }
})

async function receipts(a: Page, b: Page, fixture: Fixture) {
  await a.reload()
  await connected(a)
  const badge = a.locator('.chat-row.selected .unread')
  await badge.waitFor({ state: 'hidden' })
  await a.getByRole('button', { name: 'Поиск в переписке' }).click()
  const second = await a
    .context()
    .browser()!
    .newContext({
      baseURL: fixture.origin,
      storageState: await a.context().storageState(),
      viewport: { width: 390, height: 820 },
    })
  try {
    const phone = await second.newPage()
    phone.setDefaultTimeout(12000)
    await phone.goto('/#chats')
    const row = phone.locator('.chat-row').filter({ hasText: 'bob' })
    await row.waitFor()
    assert.equal(await phone.locator('.stream').count(), 0)
    const outgoing = b
      .locator('.stream .bubble.out')
      .filter({ hasText: 'До открытия' })
    await send(b, 'До открытия')
    await badge.getByText('1', { exact: true }).waitFor()
    await row.locator('.unread').getByText('1', { exact: true }).waitFor()
    await send(b, 'Второе непрочитанное')
    await badge.getByText('2', { exact: true }).waitFor()
    await row.locator('.unread').getByText('2', { exact: true }).waitFor()
    await outgoing.getByText('Отправлено').waitFor()
    assert.equal(await b.locator('.chat-row.selected .unread').count(), 0)
    await a.context().setOffline(true)
    await a.getByText(/Без сети · сообщения/).waitFor()
    await row.click()
    await connected(phone)
    await phone.waitForFunction(() => {
      const box = document.querySelector('.stream')
      return (
        box &&
        box.scrollHeight > box.clientHeight &&
        box.scrollHeight - box.scrollTop - box.clientHeight < 2
      )
    })
    await outgoing.getByText('Прочитано').waitFor()
    await phone.getByLabel('Назад к чатам').click()
    await row.locator('.unread').waitFor({ state: 'detached' })
    await a.context().setOffline(false)
    await connected(a)
    await badge.waitFor({ state: 'detached' })
    await send(b, 'Проверка двух вкладок')
    await badge.getByText('1', { exact: true }).waitFor()
    await row.locator('.unread').getByText('1', { exact: true }).waitFor()
    await a.getByRole('button', { name: 'Закрыть' }).click()
    await badge.waitFor({ state: 'detached' })
    await row.locator('.unread').waitFor({ state: 'detached' })
    await b.reload()
    await connected(b)
    await b
      .locator('.stream .bubble.out')
      .filter({ hasText: 'Проверка двух вкладок' })
      .getByText('Прочитано')
      .waitFor()
    console.log(
      '✓ Два устройства, скрытый чат, поиск, отметка только после просмотра, сверка после reconnect',
    )
  } finally {
    await second.close()
  }
}

async function stabilization(browser: Browser, origin: string) {
  const a = await register(browser, origin, 'daria')
  const b = await register(browser, origin, 'egor')
  await a.locator('.new-chat input').fill('egor')
  await a.locator('.new-chat button').click()
  await a.waitForURL('**/#chat/*')
  await connected(a)
  await connected(b)
  const hash = new URL(a.url()).hash
  const path = '/api/chats/' + hash.slice(6) + '/messages'
  await send(b, 'Начало истории')
  await a.locator('.stream').getByText('Начало истории').waitFor()
  const profile = async () => {
    await a.locator('.rail-tabs a[href="#profile"]').click()
    await a.getByText('Мой профиль', { exact: true }).first().waitFor()
  }
  await profile()
  await a.goto('/' + hash)
  await connected(a)
  await countRows(a, 1)
  await a.context().setOffline(true)
  await a.getByText(/Без сети · сообщения/).waitFor()
  await send(a, 'Из очереди')
  await profile()
  for (let n = 1; n <= 215; n++) {
    const response = await b.request.post(path, {
      data: { text: 'Пакет ' + n + (n <= 30 || n > 212 ? ' маркер' : '') },
    })
    assert.equal(response.status(), 201)
  }
  const ack = a
    .waitForEvent('websocket', (ws) => ws.url().endsWith('/api/events'))
    .then((ws) =>
      ws.waitForEvent('framereceived', (event) =>
        event.payload.toString().includes('"message:ack"'),
      ),
    )
  await a.context().setOffline(false)
  await ack
  await b.locator('.stream .bubble.in').getByText('Из очереди').waitFor()
  await a.context().setOffline(true)
  await a.goto('/' + hash)
  await a.locator('.stream .bubble.out').getByText('Отправлено').waitFor()
  await countRows(a, 2)
  await a.context().setOffline(false)
  await connected(a)
  await countRows(a, 217)
  assert.equal(
    await a.locator('.stream .bubble.in').filter({ hasText: 'Пакет ' }).count(),
    215,
  )
  console.log(
    '✓ После ACK в профиле восстановлены все 215 входящих и одно исходящее',
  )

  await a.reload()
  await connected(a)
  await countRows(a, 100)
  await a.getByRole('button', { name: 'Поиск в переписке' }).click()
  await a.getByLabel('Текст сообщения').fill('маркер')
  await a.getByText('Найдено: 33').waitFor()
  await a.route('**/messages?*page=1', (route) => route.abort('failed'), {
    times: 1,
  })
  await a.getByRole('button', { name: 'Далее' }).click()
  await a.getByText(/Сервер недоступен/).waitFor()
  await a.getByText('Найдено: 3', { exact: true }).waitFor()
  assert.equal(await a.locator('.history-matches .bubble').count(), 3)
  assert.equal(await a.getByLabel('Страницы результатов').count(), 0)
  await a.getByRole('button', { name: 'Повторить' }).click()
  await a.getByText('Найдено: 33').waitFor()
  await a.getByText('1 / 2').waitFor()
  await a.getByRole('button', { name: 'Закрыть' }).click()
  console.log(
    '✓ Сбой второй страницы, три локальных совпадения и повтор с первой страницы',
  )

  const search = a.getByLabel('Поиск по чатам и сообщениям')
  const response = a.waitForResponse((r) =>
    r.url().includes('/api/chats?q=live'),
  )
  await search.fill('live')
  assert.deepEqual(await (await response).json(), [])
  await a.getByText('Чаты не найдены').waitFor()
  await send(b, 'live результат')
  await a.locator('.stream .bubble.in').getByText('live результат').waitFor()
  await a.locator('.chat-row').getByText('live результат').waitFor()
  await search.fill('')
  console.log('✓ Новое сообщение обновило открытый поиск по чатам')

  await a.locator('.composer input').fill('Сохранить текст')
  const verified = a.waitForResponse((r) => r.url().endsWith('/api/me'))
  await a.clock.setFixedTime(new Date(Date.now() + 25 * 3600000))
  await a.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal((await verified).status(), 200)
  await connected(a)
  assert.equal(
    await a.locator('.composer input').inputValue(),
    'Сохранить текст',
  )
  await profile()
  await checkLogout(a)

  await b.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'))
  })
  await b.getByText(/Соединение прервано/).waitFor()
  await b.context().clearCookies()
  await b.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await b.locator('.auth form').waitFor()
  console.log(
    '✓ Черновик при перепроверке, выход с задержанным ответом, истёкшая cookie',
  )
}

async function checkLogout(page: Page) {
  await page.route(
    '**/api/me',
    async (route) => {
      const response = await route.fetch()
      await page.getByRole('button', { name: 'Выйти', exact: true }).click()
      await page.locator('.auth form').waitFor()
      await page.context().setOffline(true)
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'))
  })
  await page.waitForFunction(() => !navigator.onLine)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.auth form').waitFor()
}
