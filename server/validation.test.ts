import { expect, it } from 'vitest'
import { messageBody } from './realtime'

it('принимает текст на границе длины после удаления внешних пробелов', () => {
  const text = 'я'.repeat(4000)
  expect(messageBody.parse({ text: ' ' + text + ' ' })).toEqual({ text })
})

it.each([
  ['пустой текст', { text: ' \t ' }],
  ['слишком длинный текст', { text: 'я'.repeat(4001) }],
  ['некорректный UUID', { id: '123', text: 'привет' }],
  ['подмену автора', { senderId: 'bob', text: 'привет' }],
  ['отсутствующий текст', {}],
])('отклоняет %s', (_, input) => {
  expect(messageBody.safeParse(input).success).toBe(false)
})

it('нормализует текст до записи в PostgreSQL', () => {
  const text = '🚀' + String.fromCharCode(0xd800)
  expect(messageBody.parse({ text })).toEqual({ text: '🚀�' })
})
