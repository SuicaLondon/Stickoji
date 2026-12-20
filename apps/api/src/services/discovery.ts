import type { Measured, Provider, SearchConstraints, Turn } from '../contracts/inference.js'
import type { SearchRepository } from '../repositories/search-store.js'
import {
  searchModes,
  toolSchema,
  type Panel,
  type SearchMode,
  type SearchRequest,
  type SearchResult,
} from '../search/contracts.js'
import { createDocumentSearch, vectorMatches } from './search.js'
import {
  characterQuery,
  matchCharacters,
  type SearchCharacter,
  type VariantFilter,
} from '../search/characters.js'
import { BudgetExhausted, estimate } from './usage.js'

class ProviderFailure extends Error {}

type SearchUsage = {
  settings(): Promise<{ toolLimit: number }>
  metered<T>(operation: 'agent' | 'query', call: () => Promise<Measured<T>>): Promise<T>
}

type PanelContext = {
  constraints?: SearchConstraints
  signal?: AbortSignal
  repository: SearchRepository
  provider: Provider
  usage: SearchUsage
  search: ReturnType<typeof createDocumentSearch>
  query: string
  collections: string[]
  catalog: SearchCharacter[]
  variants: VariantFilter[]
  characterIds: string[]
  snapshot: string[]
  total: number
  toolLimit: number
}

async function runPanel(mode: SearchMode, context: PanelContext) {
  const { repository, provider, usage, search, query, collections, snapshot, total, toolLimit } =
    context
  const start = performance.now()
  const panel: Panel = {
    mode,
    actualMode: mode,
    status: 'ok',
    message: null,
    results: [],
    elapsedMs: 0,
    providerCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costMicros: 0,
    toolLimit,
    tools: [],
  }
  if (!snapshot.length) return panel

  // Any call without token counts makes the panel's usage unknown rather than zero.
  function account(operation: 'agent' | 'query', result?: Measured<unknown>) {
    const input = result?.inputTokens
    const output = result?.outputTokens
    if (
      input == null ||
      output == null ||
      panel.inputTokens === null ||
      panel.outputTokens === null ||
      panel.costMicros === null
    ) {
      panel.inputTokens = panel.outputTokens = panel.costMicros = null
      return
    }
    panel.inputTokens += input
    panel.outputTokens += output
    panel.costMicros += estimate(operation, input, output)
  }
  async function measure<T>(operation: 'agent' | 'query', call: () => Promise<Measured<T>>) {
    context.signal?.throwIfAborted()
    try {
      return await usage.metered(operation, async () => {
        panel.providerCalls++
        const result = await call()
        account(operation, result)
        return result
      })
    } catch (error) {
      if (error instanceof BudgetExhausted) throw error
      account(operation)
      throw new ProviderFailure('Provider unavailable', { cause: error })
    }
  }
  async function retrieve(method: Turn['history'][number]['mode'], term: string) {
    const includeEvidence = panel.actualMode === 'agent'
    let limit: number | undefined
    if (mode === 'agent') limit = 8
    let moving: boolean | undefined
    if (context.constraints?.motion === 'animated') moving = true
    if (context.constraints?.motion === 'static') moving = false
    let characterIds = context.characterIds
    let variants = context.variants
    if (method === 'character' || method === 'description') {
      const selected = matchCharacters(context.catalog, term, characterIds)
      if (selected.ambiguous) return []
      if (selected.ids.length || selected.variants.length) {
        variants = [...variants, ...selected.variants]
        characterIds = [...new Set([...characterIds, ...selected.ids])]
        if (!selected.rest)
          return repository.lookupDocuments(
            { collections, snapshot, includeEvidence, limit: 8, moving, characterIds, variants },
            { mode: 'character' },
          )
        term = selected.rest
      }
    }
    if (method === 'character') return []
    return search(
      {
        collections,
        query: term,
        mode: method,
        snapshot,
        includeEvidence,
        limit,
        moving,
        variants,
        characterIds,
      },
      (text) =>
        measure('query', () => {
          if (context.signal) return provider.embed(text, context.signal)
          return provider.embed(text)
        }),
    )
  }

  async function agent() {
    // A bounded set of identity hints for interpreting nicknames, never for widening scope.
    const hints = await repository.hints(collections)
    const visible = new Set((await repository.visibleCharacters(snapshot)).map((c) => c.id))
    const characters = context.catalog
      .filter((c) => visible.has(c.id))
      .slice(0, 50)
      .map(({ name, aliases, species, variants }) => ({
        name,
        aliases,
        species,
        ...(variants?.length && {
          variants: variants.map((v) => ({ name: v.name, aliases: v.aliases })),
        }),
      }))
    const seen = new Map<string, SearchResult>()
    const references = new Map<string, string>()
    function reference(id: string) {
      if (!context.constraints) return id
      let key = references.get(id)
      if (!key) {
        key = 's' + (references.size + 1)
        references.set(id, key)
      }
      return key
    }
    const history: Turn['history'] = []
    while (true) {
      const remaining = toolLimit - history.length
      if (remaining === 0 && !seen.size) {
        const failed = panel.tools.every((tool) => tool.status === 'error')
        if (failed) {
          panel.status = 'error'
          panel.message = 'Search tools unavailable. Please retry.'
        }
        return []
      }
      // The final model turn can judge the last batch, but may not run another tool.
      const decision = await measure('agent', () =>
        provider.decide(
          {
            query,
            collections: hints,
            characters,
            remaining,
            history,
            constraints: context.constraints,
          },
          context.signal,
        ),
      )
      context.signal?.throwIfAborted()
      if (!history.length && decision.constraints) context.constraints = decision.constraints
      if (remaining === 0 || !decision.calls.length) {
        let ids: string[] = []
        if (!decision.calls.length) ids = decision.ids
        const matches = [...new Set(ids)].flatMap((id) => seen.get(id) ?? []).slice(0, 8)
        const clarification = decision.clarification?.trim()
        if (!matches.length && clarification) {
          panel.status = 'clarify'
          panel.message = clarification
        }
        return matches
      }
      // Reserve slots before starting a batch so parallel attempts cannot exceed the turn cap.
      const calls = decision.calls.slice(0, remaining).map((call) => toolSchema.parse(call))
      const batch = await Promise.all(
        calls.map(async (call) => {
          try {
            return {
              ...call,
              status: 'ok' as const,
              results: await retrieve(call.mode, call.query),
            }
          } catch (error) {
            if (!(error instanceof ProviderFailure)) throw error
            if (error.cause instanceof Error && error.cause.name === 'UncertainCharge') throw error
            return { ...call, status: 'error' as const, results: [] }
          }
        }),
      )
      for (const { mode, query, status, results } of batch) {
        panel.tools.push({ mode, query, status, count: results.length })
        for (const { id, text, description, score } of results)
          seen.set(reference(id), { id, text, description, score })
        history.push({
          mode,
          query,
          status,
          results: results.map(({ id, text, description, evidence }) => ({
            id: reference(id),
            text: text.slice(0, 120),
            description: description.slice(0, 200),
            evidence,
          })),
        })
      }
    }
  }
  try {
    if (mode === 'agent') panel.results = await agent()
    else panel.results = await retrieve(mode, query)
    // Preserve recall inside the agent. Only the standalone panel lacks a model review.
    if (mode === 'vector') panel.results = vectorMatches(panel.results)
    if (
      mode === 'agent' &&
      !panel.results.length &&
      panel.status === 'ok' &&
      snapshot.length < total
    ) {
      panel.message = `Searched ${snapshot.length} of ${total} stickers. Check the queue for missing analyses.`
    }
  } catch (error) {
    context.signal?.throwIfAborted()
    if (error instanceof ProviderFailure || error instanceof BudgetExhausted) {
      panel.status = 'fallback'
      panel.actualMode = 'description'
      panel.message = 'Provider unavailable. Showing description matches.'
      panel.results = await retrieve('description', query)
    } else {
      panel.status = 'error'
      panel.message = 'Search failed. Please retry.'
    }
  }
  panel.elapsedMs = Math.round(performance.now() - start)
  return panel
}

export function createSearchService(
  repository: SearchRepository,
  usage: SearchUsage,
  provider: Provider,
) {
  const search = createDocumentSearch(repository)

  // Every requested mode searches the same initial snapshot.
  async function discover(input: SearchRequest) {
    const { query, collections, mode } = input
    if (!collections.length) return { selectionRequired: true, panels: [] }
    const catalog = await repository.characters()
    const match = matchCharacters(catalog, query, input.characterIds)
    const variants = match.variants
    const characterIds = [...new Set([...match.ids, ...(input.characterIds ?? [])])]
    const { ids, total } = await repository.scope(collections, characterIds, variants)
    let snapshot = ids
    if (match.ambiguous) snapshot = []
    let requested: readonly SearchMode[] = searchModes
    if (mode !== 'compare') requested = [mode]
    let toolLimit = 0
    if (requested.includes('agent')) toolLimit = (await usage.settings()).toolLimit

    const context = {
      catalog,
      variants,
      characterIds,
      repository,
      provider,
      usage,
      search,
      query,
      collections,
      snapshot,
      total,
      toolLimit,
    }
    const panels = await Promise.all(requested.map((mode) => runPanel(mode, context)))
    if (panels.some((panel) => panel.results.length)) {
      const current = new Set((await repository.scope(collections, characterIds, variants)).ids)
      for (const panel of panels) {
        panel.results = panel.results.filter((result) => current.has(result.id))
      }
    }
    return { selectionRequired: false, panels }
  }

  async function privateTurn(
    input: {
      collections: string[]
      collectionName?: string
      query: string
      constraints: SearchConstraints
      signal: AbortSignal
    },
    claim: () => Promise<'claimed' | 'limit' | 'duplicate'>,
  ) {
    const catalog = await repository.characters()
    const query = characterQuery(catalog, input.query, input.collectionName)
    const previous = matchCharacters(catalog, input.constraints.subject)
    let named = matchCharacters(catalog, query)
    if (!named.ids.length && !named.ambiguous) named = matchCharacters(catalog, query, previous.ids)
    let variants = named.variants
    if (!named.ids.length && !variants.length) variants = previous.variants
    let characterIds = named.ids
    if (!characterIds.length) characterIds = previous.ids
    const { ids, total } = await repository.scope(input.collections, characterIds, variants)
    if (named.ambiguous) return { status: 'ambiguous' as const }
    if (!ids.length && characterIds.length) return { status: 'no-character' as const, characterIds }
    if (!ids.length) return { status: 'empty' as const }
    const { toolLimit } = await usage.settings()
    input.signal.throwIfAborted()
    const status = await claim()
    if (status === 'duplicate') return { status: 'duplicate' as const }
    if (status === 'limit') return { status: 'limit' as const }
    const context = {
      ...input,
      query,
      catalog,
      variants,
      characterIds,
      snapshot: ids,
      total,
      toolLimit,
      repository,
      provider,
      usage,
      search,
    }
    const panel = await runPanel('agent', context)
    if (panel.results.length) {
      const current = new Set(
        (await repository.scope(input.collections, characterIds, variants)).ids,
      )
      panel.results = panel.results.filter((r) => current.has(r.id))
    }
    return { status: 'claimed' as const, panel, constraints: context.constraints }
  }

  return { discover, privateTurn, search }
}
