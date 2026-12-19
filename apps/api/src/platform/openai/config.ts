export const model = 'gpt-6-luna'
export const embeddingModel = 'text-embedding-3-small'

export const generation = {
  maxRetries: 0,
  maxOutputTokens: 1024,
  providerOptions: { openai: { store: false } },
}
