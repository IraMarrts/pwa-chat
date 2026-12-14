import { URL } from 'node:url'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import { readdirSync } from 'node:fs'

const layers = ['app', 'pages', 'widgets', 'features', 'entities', 'shared']
const restrict = (files, groups) => ({
  files,
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { regex: '^\\.', message: 'Для локальных импортов используйте @/.' },
          ...groups.map((group) => ({
            group,
            message: 'Соблюдайте направление слоёв FSD и публичный API слайса.',
          })),
        ],
      },
    ],
  },
})

const boundaries = layers.flatMap((layer, index) => {
  const forbidden = layers.slice(0, index).map((name) => '@/' + name + '/**')
  const lowerInternals = layers
    .slice(index + 1)
    .filter((name) => name !== 'shared')
    .map((name) => '@/' + name + '/*/**')
  const groups = [forbidden, lowerInternals].filter((group) => group.length)
  if (layer === 'app' || layer === 'shared')
    return [restrict(['apps/shell/src/' + layer + '/**/*.{ts,tsx}'], groups)]
  const slices = readdirSync(
    new URL('./apps/shell/src/' + layer + '/', import.meta.url),
    {
      withFileTypes: true,
    },
  ).filter((item) => item.isDirectory())
  return slices.map((slice) => {
    const siblings = slices
      .filter((other) => other !== slice)
      .map((other) => '@/' + layer + '/' + other.name)
    return restrict(
      ['apps/shell/src/' + layer + '/' + slice.name + '/**/*.{ts,tsx}'],
      [...groups, ...siblings.map((path) => [path, path + '/**'])],
    )
  })
})

export default tseslint.config(
  {
    ignores: [
      '.chat-data/**',
      '**/dist/**',
      '**/.mf/**',
      '**/__mf__virtual/**',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/shell/src/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
  ...boundaries,
)
