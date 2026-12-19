import { embed } from 'ai'
import { dimensions, isEmbedding, type Provider } from '../../contracts/inference.js'
import { checkEmbeddingInput, openAIClient, openAIRequest, requestDeadline } from './client.js'
import { embeddingModel } from './config.js'

export const embedText: Provider['embed'] = async (text, signal) => {
  checkEmbeddingInput(text)
  const deadline = requestDeadline(20_000, signal)
  return openAIRequest(async () => {
    const result = await embed({
      model: openAIClient().embedding(embeddingModel),
      value: text,
      dimensions,
      maxRetries: 0,
      abortSignal: deadline,
    })
    if (!isEmbedding(result.embedding)) throw new Error('Invalid embedding.')
    return { value: result.embedding, inputTokens: result.usage.tokens, outputTokens: 0 }
  }, deadline)
}
