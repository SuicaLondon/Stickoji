import { generateText, Output } from 'ai'
import { decisionSchema, privateDecisionSchema, type Provider } from '../../contracts/inference.js'
import { searchPrompt } from '../../prompts/search.js'
import { checkPromptSize, openAIClient, openAIRequest, requestDeadline } from './client.js'
import { generation, model } from './config.js'

export const decide: Provider['decide'] = async (turn, signal) => {
  const prompt = JSON.stringify(turn)
  let system = searchPrompt.system(turn.remaining)
  if (turn.constraints) system += '\n' + searchPrompt.private
  checkPromptSize(system, prompt)
  const refine = turn.constraints && !turn.history.length
  const deadline = requestDeadline(30_000, signal)
  return openAIRequest(async () => {
    const result = await generateText({
      ...generation,
      model: openAIClient().responses(model),
      abortSignal: deadline,
      system,
      prompt,
      output: Output.object({ schema: refine ? privateDecisionSchema : decisionSchema }),
    })
    const { relatedIds, ids, ...decision } = result.output
    const matches = [...ids]
    if (!turn.constraints || !ids.length) matches.push(...relatedIds)
    return {
      value: { ...decision, ids: matches },
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    }
  }, deadline)
}
