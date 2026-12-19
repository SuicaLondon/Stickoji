import { generateText, Output } from 'ai'
import { characterDetails } from '../../catalog/characters.js'
import type { Provider } from '../../contracts/inference.js'
import { characterPrompt } from '../../prompts/character.js'
import { checkPromptSize, openAIClient, openAIRequest, requestDeadline } from './client.js'
import { generation, model } from './config.js'

export const draftCharacter: NonNullable<Provider['draftCharacter']> = async (
  name,
  collections,
) => {
  const prompt = JSON.stringify({ name, collections })
  checkPromptSize(characterPrompt, prompt)
  return openAIRequest(async () => {
    const result = await generateText({
      ...generation,
      model: openAIClient().responses(model),
      system: characterPrompt,
      abortSignal: requestDeadline(45000),
      output: Output.object({ schema: characterDetails }),
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: prompt }],
        },
      ],
    })
    return {
      value: result.output,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    }
  })
}
