import type { ReviewField } from './review-fields'

// Each field keeps the label the inspector gives it.
export const fieldLabels = {
  text: 'lettering',
  description: 'description',
  characters: 'characters',
  actions: 'actions',
  emotions: 'emotions',
  intent: 'intent',
  tags: 'tags',
  motion: 'motion',
  keywords: 'keywords',
} as const satisfies Record<ReviewField, string>
