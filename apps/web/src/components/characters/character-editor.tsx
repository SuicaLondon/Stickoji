import { ChevronLeft } from 'lucide-react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useCharacterForm, type FormOrigin } from '../../hooks/characters/use-character-form'
import type { Character, Collection } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import { ButtonLink } from '../ui/button-link'
import { Notice } from '../ui/notice'
import { EditConflict } from './edit-conflict'
import { EditorFooter } from './editor-footer'
import { EditorIdentification } from './editor-identification'
import { EditorProfile } from './editor-profile'
import { UnlinkedNotice } from './unlinked-notice'

// Creates a character, by hand or from an AI draft, or edits one. Nothing is saved until Save,
// and an AI draft never saves or starts analysis on its own. Once a new profile is saved but its
// sticker link failed, the form holds still and offers only the link again.
export function CharacterEditor({
  character,
  origin,
  collections,
}: {
  character: Character | undefined
  origin: FormOrigin
  collections: Collection[]
}) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters
  const form = useCharacterForm(character, origin)
  const stickers = useStickerMap()
  const originSticker = stickers.get(origin.stickerId ?? '')
  let title = m.createTitle
  if (character) title = t(m.editTitle, { name: character.name })
  let waiting: string | undefined
  if (form.saving) waiting = messages.common.saving
  let unfinished: string | undefined
  if (form.aliasLeft) unfinished = m.aliasNotAdded
  const back = backLabel(character, origin, collections, {
    directory: m.back,
    library: messages.nav.library,
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-4 px-5 py-5 lg:px-8 lg:pb-8"
      onSubmit={(event) => {
        event.preventDefault()
        form.submit()
      }}
    >
      <header className="flex flex-col items-start gap-2">
        <ButtonLink href={form.back} variant="ghost" size="sm" className="-ml-2 pl-2">
          <ChevronLeft aria-hidden className="size-4" />
          {back}
        </ButtonLink>
        <h1 className="font-display text-display text-balance break-words">{title}</h1>
      </header>
      {/* During a save every control in here waits. `disabled` would drop focus to the page. */}
      <fieldset
        disabled={form.unlinked !== undefined}
        aria-disabled={form.saving || undefined}
        title={waiting}
        onClickCapture={(event) => {
          if (!form.saving) return
          event.preventDefault()
          event.stopPropagation()
        }}
        className="flex min-w-0 flex-col gap-4"
      >
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <EditorProfile form={form} collections={collections} />
          <EditorIdentification form={form} />
        </div>
        {character === undefined && originSticker && (
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={form.linkOrigin}
              onChange={(event) => form.setLinkOrigin(event.target.checked)}
              className="size-4 in-aria-disabled:cursor-not-allowed in-aria-disabled:opacity-60"
            />
            {t(m.linkOrigin, { code: catalogCode(originSticker.digest) })}
          </label>
        )}
      </fieldset>
      {form.error && <Notice tone="danger">{errorMessage(form.error)}</Notice>}
      <EditConflict
        form={form}
        waiting={unfinished}
        labels={{
          name: m.name,
          aliases: m.aliases,
          species: m.species,
          description: m.description,
          visualFeatures: m.visualFeatures,
          avatarStickerId: m.avatar,
          referenceStickerIds: m.references,
          collectionIds: m.collections,
        }}
      />
      {form.unlinked && (
        <UnlinkedNotice
          form={form}
          saved={form.unlinked}
          code={catalogCode(originSticker?.digest ?? '')}
        />
      )}
      {form.unlinked === undefined && <EditorFooter form={form} />}
    </form>
  )
}

// The way back names the place the form returns to.
function backLabel(
  character: Character | undefined,
  origin: FormOrigin,
  collections: Collection[],
  names: { directory: string; library: string },
) {
  if (character) return character.name
  if (origin.stickerId !== null) return names.library
  const collection = collections.find((item) => item.id === origin.collectionId)
  return collection?.name ?? names.directory
}
