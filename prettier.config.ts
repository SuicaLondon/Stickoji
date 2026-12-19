import type { Config } from 'prettier'
import type { PluginOptions } from 'prettier-plugin-tailwindcss'

const webOptions = {
  tailwindStylesheet: './apps/web/src/styles.css',
  tailwindFunctions: ['cn'],
} satisfies PluginOptions

export default {
  semi: false,
  singleQuote: true,
  printWidth: 100,
  plugins: ['prettier-plugin-tailwindcss'],
  overrides: [{ files: 'apps/web/**', options: webOptions }],
} satisfies Config
