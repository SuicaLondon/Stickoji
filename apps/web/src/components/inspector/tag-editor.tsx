import { Plus } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useUnsaved } from '../../hooks/app/use-unsaved'
import { useSaveTags } from '../../hooks/sticker/use-stickers'
import { useTagDraft } from '../../hooks/sticker/use-tag-draft'
import { TagChip } from '../sticker/tag-chip'
import { Button } from '../ui/button'
import { EmptyValue } from '../ui/empty-value'
import { Hint } from '../ui/hint'
import { Input } from '../ui/input'
import { Notice } from '../ui/notice'

// Manual tags keep the operator's own language and survive reanalysis.
export function TagEditor({ stickerId, tags }: { stickerId: string; tags: string[] }) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.inspector
  const draft = useTagDraft(tags)
  const save = useSaveTags(stickerId)
  useUnsaved(draft.dirty || draft.canAdd, routeHref('library', { sticker: stickerId }))
  if (!canEditCatalog)
    return (
      <div className="flex flex-wrap gap-1">
        {tags.length === 0 && <EmptyValue>{messages.common.none}</EmptyValue>}
        {tags.map((tag) => (
          <TagChip key={tag} tag={tag} kind="manual" />
        ))}
      </div>
    )
  let saving: string | undefined
  if (save.isPending) saving = messages.common.saving
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        {draft.tags.map((tag) => (
          <TagChip
            key={tag}
            tag={tag}
            kind="manual"
            removeLabel={t(m.removeTag, { tag })}
            waiting={saving}
            onRemove={() => draft.remove(tag)}
          />
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          draft.add()
        }}
      >
        <Input
          size="sm"
          value={draft.input}
          onChange={(event) => draft.setInput(event.target.value)}
          aria-label={m.addTag}
          placeholder={m.addTag}
          maxLength={80}
          className="h-8 flex-1 px-2"
        />
        <Button
          size="icon"
          type="submit"
          aria-label={m.addTagAction}
          disabled={!draft.canAdd}
          unavailable={save.isPending}
          title={saving}
        >
          <Plus aria-hidden className="size-4" />
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!draft.dirty && !save.isPending}
          busy={save.isPending}
          onClick={() => save.mutate(draft.edits, { onSuccess: draft.settle })}
        >
          {m.saveTags}
        </Button>
      </form>
      <Hint size="data">{m.manualHint}</Hint>
      {save.isError && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
      {save.isSuccess && !draft.dirty && <Notice tone="ok">{m.tagsSaved}</Notice>}
    </div>
  )
}
