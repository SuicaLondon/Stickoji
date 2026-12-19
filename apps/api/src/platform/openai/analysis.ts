import { generateText, Output } from 'ai'
import sharp from 'sharp'
import {
  analysisFrameCounts,
  visualAnalysisSchema,
  variantAnalysisSchema,
  setAnalysisSchema,
  type Provider,
} from '../../contracts/inference.js'
import { analysisPrompt } from '../../prompts/analysis.js'
import { checkPromptSize, openAIClient, openAIRequest } from './client.js'
import { generation, model } from './config.js'

// Improve contrast and legibility for small transparent previews without changing stored artwork.
async function modelImage(image: Buffer) {
  const data = await sharp(image)
    .resize(512, 512, { fit: 'inside' })
    .flatten({ background: '#bcbcbc' })
    .png()
    .toBuffer()
  return { type: 'file' as const, mediaType: 'image/png', data }
}

export const analyze: Provider['analyze'] = async (images, context) => {
  const frameCount = images.length
  if (frameCount !== analysisFrameCounts.still && frameCount !== analysisFrameCounts.animation) {
    throw new Error('Expected one still or four ordered frames.')
  }
  const generate = context?.generate
  const hasVariants = context?.candidates?.some((c) => c.variants?.length)
  const system = analysisPrompt.system(Boolean(generate), hasVariants)
  const targetSchema = hasVariants ? variantAnalysisSchema : visualAnalysisSchema
  let schema: typeof targetSchema | typeof setAnalysisSchema = targetSchema
  if (generate) schema = targetSchema.extend({ setContext: setAnalysisSchema.shape.setContext })
  const hints = JSON.stringify({
    candidates: context?.candidates?.map(
      ({ name, aliases, species, description, visualFeatures, variants }, index) => ({
        candidate: index + 1,
        name,
        aliases,
        species,
        description,
        visualFeatures,
        variants: variants?.map(({ name, aliases, visualFeatures }, i) => ({
          variant: i + 1,
          name,
          aliases,
          visualFeatures,
        })),
      }),
    ),
    sets: context?.sets,
    collections: context?.collections,
    setToSummarize: generate?.name,
  })
  const prompt = analysisPrompt.target(hints, frameCount)
  checkPromptSize(system, prompt, frameCount + (generate?.samples.length ?? 0))
  const [targets, samples] = await Promise.all([
    Promise.all(images.map(modelImage)),
    Promise.all((generate?.samples ?? []).map(modelImage)),
  ])
  return openAIRequest(async () => {
    const result = await generateText({
      ...generation,
      maxOutputTokens: 1536,
      providerOptions: { openai: { ...generation.providerOptions.openai, reasoningEffort: 'low' } },
      model: openAIClient().responses(model),
      abortSignal: AbortSignal.timeout(45_000),
      system,
      output: Output.object({ schema }),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...targets,
            ...samples.flatMap((sample, index) => [
              { type: 'text' as const, text: analysisPrompt.reference(index + 1) },
              sample,
            ]),
          ],
        },
      ],
    })
    const usage = {
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    }
    const { characters, ...fields } = targetSchema.parse(result.output)
    // A still can depict motion blur without having animation frames.
    if (frameCount === analysisFrameCounts.still) fields.motion = null
    const matched = characters.map(({ candidate }) => {
      if (candidate !== null) return context?.candidates?.[candidate - 1]
    })
    const variantIds = characters.map((subject, i) => {
      if (!('variant' in subject) || typeof subject.variant !== 'number') return null
      return matched[i]?.variants?.[subject.variant - 1]?.id ?? null
    })
    const value = {
      ...(hasVariants && { variantIds }),
      ...fields,
      characters: characters.map(({ species }, i) => matched[i]?.name ?? species),
      characterIds: matched.map((c) => c?.id ?? null),
    }
    if (!generate) return { value, ...usage }
    const { setContext } = setAnalysisSchema.parse(result.output)
    return { value, setContext, ...usage }
  })
}
