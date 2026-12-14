import type { Browser, Page } from 'playwright'

export async function register(browser: Browser, origin: string, name: string) {
  const context = await browser.newContext({ baseURL: origin })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await page.goto('/')
  await page.getByText('Создать аккаунт').click()
  await page.locator('[name=username]').fill(name)
  await page.locator('[name=displayName]').fill(name)
  await page.locator('[name=password]').fill('browser-test-password')
  await page.locator('.auth form button').click()
  await page.locator('.new-chat').waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  return page
}

export async function connected(page: Page) {
  await page
    .locator('.person')
    .getByText(/Подключено/)
    .waitFor()
}
export async function send(page: Page, text: string) {
  await page.locator('.composer input').fill(text)
  await page.locator('.composer button').click()
  await page.locator('.stream .bubble.out').filter({ hasText: text }).waitFor()
}
export async function countRows(page: Page, count: number) {
  await page.waitForFunction(
    (n) => document.querySelectorAll('.stream .bubble').length === n,
    count,
  )
}
