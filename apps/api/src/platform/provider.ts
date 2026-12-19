import type { Provider } from '../contracts/inference.js'
import { draftCharacter } from './openai/character.js'
import { analyze } from './openai/analysis.js'
import { embedText } from './openai/embedding.js'
import { decide } from './openai/search.js'

export const provider: Provider = { draftCharacter, analyze, embed: embedText, decide }
