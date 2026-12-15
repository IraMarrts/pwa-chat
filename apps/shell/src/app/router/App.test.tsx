import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AuthPage } from '@/pages/auth'

it('показывает форму входа и переход к регистрации', () => {
  const markup = renderToStaticMarkup(<AuthPage onAuth={() => {}} />)
  expect(markup).toContain('Вход в Web Telegram')
  expect(markup).toContain('Создать аккаунт')
  expect(markup).toContain('type="password"')
})
