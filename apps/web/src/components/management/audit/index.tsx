import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { History, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { ApiError, get } from '../../../api/client'
import { keys } from '../../../api/query-keys'
import { useI18n } from '../../../hooks/app/use-i18n'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { Input } from '../../ui/input'
import { Notice } from '../../ui/notice'
import { Panel } from '../../ui/panel'
import { RetryNotice } from '../../ui/retry-notice'
import { Skeleton } from '../../ui/skeleton'
import { AuditRow } from './audit-row'

const empty = { actorId: '', targetId: '' }

export function AuditPanel() {
  const { messages } = useI18n()
  const m = messages.auditPanel
  const client = useQueryClient()
  const [draft, setDraft] = useState(empty)
  const [filters, setFilters] = useState(empty)
  const filtered = Boolean(filters.actorId || filters.targetId)
  const queryKey = [...keys.audit, filters]
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      get('/audit', {
        actorId: filters.actorId || undefined,
        targetId: filters.targetId || undefined,
        before: pageParam,
        limit: 25,
      }),
    getNextPageParam: (page) => page.nextBefore,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const error = query.error
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null
  const invalid = error instanceof ApiError && error.status === 400
  const entries = query.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <Panel as="section" className="flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-heading">{m.title}</h2>
        <Button
          size="sm"
          busy={query.isFetching && !query.isFetchingNextPage}
          onClick={() => client.resetQueries({ queryKey })}
        >
          {!query.isFetching && <RefreshCw aria-hidden className="size-3.5" />}
          {m.refresh}
        </Button>
      </div>
      <form
        className="grid items-end gap-3 sm:grid-cols-2 md:grid-cols-8"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters({ actorId: draft.actorId.trim(), targetId: draft.targetId.trim() })
        }}
      >
        <div className="md:col-span-2">
          <Field label={m.actor}>
            {() => (
              <Input
                inputMode="numeric"
                placeholder={m.actorHint}
                value={draft.actorId}
                onChange={(event) => setDraft({ ...draft, actorId: event.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="md:col-span-3">
          <Field label={m.target}>
            {() => (
              <Input
                placeholder={m.targetHint}
                value={draft.targetId}
                onChange={(event) => setDraft({ ...draft, targetId: event.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-1 sm:col-span-2 md:col-span-3">
          <Button
            type="submit"
            variant="primary"
            disabled={
              draft.actorId.trim() === filters.actorId && draft.targetId.trim() === filters.targetId
            }
          >
            {m.apply}
          </Button>
          {(filtered || draft.actorId || draft.targetId) && (
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(empty)
                setFilters(empty)
              }}
            >
              {m.clear}
            </Button>
          )}
        </div>
      </form>
      {query.isPending && (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">{messages.common.loading}</span>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      )}
      {invalid && <Notice tone="danger">{m.invalid}</Notice>}
      {error && !invalid && !query.isFetchNextPageError && <RetryNotice query={query} />}
      {query.isSuccess && !entries.length && (
        <div
          role="status"
          className="flex flex-col items-center gap-1 border-t border-line py-6 text-center"
        >
          <span className="mb-2 flex size-14 -rotate-3 items-center justify-center rounded-slot border-2 border-dashed border-line-strong slot">
            <History aria-hidden className="size-6 text-faint" />
          </span>
          <p className="font-display text-title">
            {filtered && m.noMatch}
            {!filtered && m.empty}
          </p>
        </div>
      )}
      {entries.length > 0 && (
        <ol className="divide-y divide-line border-t border-line">
          {entries.map((entry, index) => (
            <AuditRow key={entry.id} entries={entries} index={index} />
          ))}
        </ol>
      )}
      {query.isFetchNextPageError && !invalid && (
        <RetryNotice
          query={{ error, isFetching: query.isFetching, refetch: query.fetchNextPage }}
        />
      )}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <Button
          size="sm"
          className="self-center"
          busy={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {m.older}
        </Button>
      )}
    </Panel>
  )
}
