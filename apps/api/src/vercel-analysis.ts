import type { Pool } from 'pg'
import { createAssets } from './catalog/sticker-assets.js'
import { hostedFrames } from './catalog/hosted-frames.js'
import { AssetUnavailable } from './contracts/asset-storage.js'
import { createContextRepository } from './repositories/context-store.js'
import { createJobRepository } from './repositories/job-store.js'
import { createFileLookup } from './repositories/media-store.js'
import { createJobService, type AnalysisProvider } from './services/jobs.js'
import { analysisDownloads, createTelegramAssetStorage } from './services/telegram-assets.js'
import type { TelegramIntakeOptions } from './services/telegram-imports.js'
import { handleCallback } from '@vercel/queue'
import { z } from 'zod'
import { analysisTopic } from './platform/analysis-queue.js'
import { hostedDashboardAccess } from './platform/dashboard-access.js'
import { createRuntimePool } from './platform/db.js'
import { analyze } from './platform/openai/analysis.js'
import { embedText } from './platform/openai/embedding.js'
import { createOpenAIKeyRepository } from './repositories/openai-key-store.js'
import { createJobConsumer, RetryDelivery } from './services/hosted-analysis.js'
import { createOpenAIAccounts, type OpenAIConfig } from './services/openai-dispatch.js'

export function createHostedAnalysisWorker(
  db: Pool,
  client: TelegramIntakeOptions['client'],
  provider: AnalysisProvider,
  openAI: OpenAIConfig = {},
) {
  const source = createTelegramAssetStorage(createFileLookup(db), analysisDownloads(client), {
    async read() {
      throw new AssetUnavailable('Only published Telegram stickers can be analyzed.')
    },
  })
  const repository = createJobRepository(db, { hosted: true })
  // Resolve keys per attempt so a warm worker sees changes and pauses on missing keys.
  const { dispatch } = createOpenAIAccounts(createOpenAIKeyRepository(db), openAI)
  const jobs = createJobService(
    repository,
    createContextRepository(db),
    provider,
    createAssets(source, hostedFrames).frames,
    dispatch,
  )

  return createJobConsumer(jobs, repository)
}

const message = z.strictObject({ jobId: z.uuid() })

function createWorker(env: NodeJS.ProcessEnv) {
  const { telegram, openAI } = hostedDashboardAccess(env)
  if (!telegram || !openAI) throw new Error('Analysis is not configured.')
  const db = createRuntimePool(env)
  return createHostedAnalysisWorker(db, telegram.client, { analyze, embed: embedText }, openAI)
}

let work: ReturnType<typeof createWorker> | undefined

export default {
  fetch: handleCallback<unknown>(
    async (payload, metadata) => {
      if (process.env.VERCEL_ENV !== 'production' || metadata.topicName !== analysisTopic) return
      const parsed = message.safeParse(payload)
      if (!parsed.success) return
      work ??= createWorker(process.env)
      await work(parsed.data.jobId)
    },
    {
      retry(error) {
        if (error instanceof RetryDelivery) return { afterSeconds: error.delaySeconds }
        return { afterSeconds: 30 }
      },
    },
  ),
}
