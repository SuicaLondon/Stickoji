import { useState } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useDeleteVariant } from '../../hooks/characters/use-characters'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Variant } from '../../types/api'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
import { Notice } from '../ui/notice'
import { Hint } from '../ui/hint'
import { ConfirmDialog } from '../ui/confirm-dialog'
import { CharacterPhoto } from './character-photo'
import { VariantEditor } from './variant-editor'

export function ProfileVariants({ entry }: { entry: CharacterEntry }) {
  const { messages, t } = useI18n()
  const m = messages.variants
  const [editing, setEditing] = useState<Variant | 'new'>()
  const [deleting, setDeleting] = useState<Variant>()
  // The confirmation can be closed before the API answers. By then another form may be open here.
  const remove = useDeleteVariant((id) =>
    setEditing((open) => {
      if (open !== 'new' && open?.id === id) return undefined
      return open
    }),
  )
  const errorMessage = useErrorMessage()
  const stickers = useStickerMap()
  const { character, linked } = entry
  return (
    <Panel as="section" className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-title">{m.title}</h2>
        {canEditCatalog && !editing && (
          <Button size="sm" onClick={() => setEditing('new')}>
            {m.add}
          </Button>
        )}
      </div>
      <Hint>{m.hint}</Hint>
      {character.variants?.map((v) => {
        const count = linked.filter((a) => a.binding.variantId === v.id).length
        return (
          <div key={v.id} className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <CharacterPhoto sticker={stickers.get(v.avatarStickerId ?? '')} size="row" />
            <div className="min-w-0 flex-1 break-words">
              <h3 className="font-semibold">{v.name}</h3>
              <p className="text-data text-muted">
                {[t(messages.characters.stickers, { count }), ...v.aliases].join(' · ')}
              </p>
            </div>
            {canEditCatalog && !editing && (
              <Button size="sm" onClick={() => setEditing(v)}>
                {m.edit}
              </Button>
            )}
          </div>
        )
      })}
      {editing && (
        <VariantEditor
          characterId={character.id}
          initial={editing}
          onClose={() => setEditing(undefined)}
          onDelete={setDeleting}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          tone="danger"
          title={t(m.confirm, { name: deleting.name })}
          confirmLabel={m.remove}
          busy={remove.isPending}
          onClose={() => {
            remove.reset()
            setDeleting(undefined)
          }}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(undefined) })}
        >
          <p>{m.note}</p>
          {remove.error && <Notice tone="danger">{errorMessage(remove.error)}</Notice>}
        </ConfirmDialog>
      )}
    </Panel>
  )
}
