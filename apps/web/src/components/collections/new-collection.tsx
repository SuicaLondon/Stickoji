import { FolderPlus } from 'lucide-react'
import { useId, useState } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useLeaveFor } from '../../hooks/app/use-unsaved'
import { useCreateCollection } from '../../hooks/collections/use-collections'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Notice } from '../ui/notice'

// The shelf's empty place: name a collection here and its page opens as soon as it exists.
export function NewCollection() {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.collections
  const titleId = useId()
  const [name, setName] = useState('')
  const create = useCreateCollection()
  const leaveFor = useLeaveFor()
  const trimmed = name.trim()

  // Waits for the promise: a callback given to `mutate` is skipped while SessionGate hides the page.
  function save() {
    create.mutateAsync(trimmed).then(
      (collection) => {
        // The admin may stay for a note they are writing, and that name is taken now.
        setName('')
        leaveFor(routeHref('collections', { collection: collection.id }))
      },
      () => {}, // Shown as `create.error`.
    )
  }

  return (
    <form
      aria-labelledby={titleId}
      className="flex h-full flex-col rounded-panel border-2 border-dashed border-line-strong p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (trimmed !== '') save()
      }}
    >
      <span className="flex flex-1 flex-col items-center justify-center gap-3 px-2 py-5 text-center">
        <FolderPlus aria-hidden className="size-7 text-faint" />
        <h2 id={titleId} className="font-display text-heading">
          {m.create}
        </h2>
      </span>
      <span className="flex flex-col gap-2 p-2">
        {create.isError && <Notice tone="danger">{errorMessage(create.error)}</Notice>}
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label={m.namePlaceholder}
          placeholder={m.namePlaceholder}
          maxLength={100}
          readOnly={create.isPending}
        />
        <Button type="submit" variant="primary" disabled={trimmed === ''} busy={create.isPending}>
          {m.createAction}
        </Button>
      </span>
    </form>
  )
}
