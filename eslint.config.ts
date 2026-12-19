import type { Linter } from 'eslint'
import { defineConfig } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import ts from 'typescript-eslint'

// Tailwind arbitrary values and variants such as w-[42rem] or [&_svg]:size-4.
// Use a theme token from apps/web/src/styles.css or a built-in utility instead.
const arbitraryTailwind = String.raw`/[a-z0-9]-\[|(^|[\s:!])\[([a-z-]+:|[&@])/`
const arbitraryMessage =
  'Avoid Tailwind arbitrary values and variants. Use a theme token or a built-in utility.'

export default defineConfig([
  ...ts.configs.recommended,
  { ignores: ['**/node_modules/**', '**/dist/**', 'apps/web/src/types/openapi.ts'] },
  ...['http', 'services'].map<Linter.Config>((layer) => {
    const databaseImports = ['drizzle-orm/*', '**/platform/db.*', '**/platform/schema.*']
    if (layer === 'http') databaseImports.push('**/repositories/**')
    return {
      files: [`apps/api/src/${layer}/**/*.ts`],
      ignores: ['**/*.test.ts'],
      rules: {
        'no-nested-ternary': 'error',
        'no-restricted-imports': [
          'error',
          { paths: ['pg', 'drizzle-orm'], patterns: databaseImports },
        ],
      },
    }
  }),
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': { meta: reactHooks.meta, rules: reactHooks.rules } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Branch with early returns, lookup records and state variants instead.
      'no-ternary': 'error',
      'no-implicit-coercion': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=${arbitraryTailwind}]`, message: arbitraryMessage },
        { selector: `TemplateElement[value.raw=${arbitraryTailwind}]`, message: arbitraryMessage },
      ],
    },
  },
])
