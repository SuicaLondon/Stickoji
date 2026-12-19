import type { Configuration } from 'lint-staged'

export default {
  '**/*.{ts,tsx}': ['eslint --max-warnings 0 --no-warn-ignored', 'pnpm format --write'],
  'apps/**/*.css': 'pnpm format --write',
} satisfies Configuration
