import { parsers as babel } from 'prettier/plugins/babel'
import { parsers as ts } from 'prettier/plugins/typescript'

function separateImports(parser) {
  return {
    ...parser,
    async preprocess(text, options) {
      const ast = await parser.parse(text, options)
      const { body } = ast.program ?? ast
      const last = body.findLastIndex(
        (node) => node.type === 'ImportDeclaration',
      )
      if (last < 0 || !body[last + 1]) return text

      // Оставляем комментарии в строке импорта рядом с ним, а JSDoc — с кодом.
      let end = parser.locEnd(body[last])
      for (const comment of ast.comments ?? []) {
        const start = parser.locStart(comment)
        if (start < end) continue
        if (!/^[ \t]*$/.test(text.slice(end, start))) break
        end = parser.locEnd(comment)
      }
      const rest = text.slice(end)
      if (/^[ \t]*\n[ \t]*\n/.test(rest)) return text
      return text.slice(0, end) + '\n\n' + rest.trimStart()
    },
  }
}

export default {
  singleQuote: true,
  semi: false,
  plugins: [
    {
      parsers: {
        babel: separateImports(babel.babel),
        typescript: separateImports(ts.typescript),
      },
    },
  ],
}
