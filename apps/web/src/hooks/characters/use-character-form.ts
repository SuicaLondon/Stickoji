import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, get, post } from '../../api/client'
import type { Character, CharacterDraft } from '../../types/api'
import {
  blankValues,
  conflicts,
  createRequest,
  draftedValues,
  isNamed,
  isUnchanged,
  rebased,
  reverted,
  same,
  shownValues,
  updateRequest,
  valuesOf,
  withAlias,
  withDraft,
  type CharacterField,
  type CharacterValues,
} from '../../utils/characters/character-form'
import { toggled } from '../../utils/shared/list'
import { useAction } from '../app/use-action'
import { routeHref } from '../app/use-route'
import { useLeaveFor, useUnsaved } from '../app/use-unsaved'
import { charactersQuery, profileKeys, useBindStickers, useCreateCharacter } from './use-characters'

// Where a new character was started: a collection's page or a sticker's inspector. The form
// returns there after saving or cancelling.
export type FormOrigin = { collectionId: string | null; stickerId: string | null }

// A draft that filled the form, with the values it replaced, so discarding it restores them.
type AppliedDraft = { before: CharacterValues; costMicros: number | null }

// The profile as this form shows it, and what was edited.
type ProfileEdit = { profile: Character; base: CharacterValues; values: CharacterValues }

function initialValues(character: Character | undefined, origin: FormOrigin) {
  if (character) return valuesOf(character)
  const values = blankValues()
  if (origin.collectionId !== null) values.collectionIds = [origin.collectionId]
  if (origin.stickerId !== null) {
    values.avatarStickerId = origin.stickerId
    values.referenceStickerIds = [origin.stickerId]
  }
  return values
}

function returnHref(character: Character | undefined, origin: FormOrigin) {
  if (character) return routeHref('characters', { character: character.id })
  if (origin.stickerId !== null) return routeHref('library', { sticker: origin.stickerId })
  if (origin.collectionId !== null)
    return routeHref('collections', { collection: origin.collectionId })
  return routeHref('characters')
}

function savedValues(character: Character | undefined) {
  if (character === undefined) return undefined
  return valuesOf(character)
}

// Fields this form changed that were also saved elsewhere since it opened.
function clashesWith(
  saved: CharacterValues | undefined,
  base: CharacterValues,
  values: CharacterValues,
) {
  if (saved === undefined) return []
  return conflicts(base, values, saved)
}

// The profile form for a new character or an existing one. Edits stay in the form until it is
// saved. Fields the admin leaves alone show the saved profile as it refreshes, and an update
// sends only the fields changed here, so a change saved elsewhere meanwhile stays. A field
// changed on both sides is replaced only when the admin says so.
export function useCharacterForm(character: Character | undefined, origin: FormOrigin) {
  const client = useQueryClient()
  // Where each field's edit is measured from: the value the form opened with, or the saved
  // value when the field was first changed.
  const [base, setBase] = useState(() => initialValues(character, origin))
  const [values, setValues] = useState(base)
  const [alias, setAlias] = useState('')
  const [linkOrigin, setLinkOrigin] = useState(true)
  const [draft, setDraft] = useState<AppliedDraft>()
  // A new profile once saved, which is never saved again, and the same profile when the link
  // to its sticker failed.
  const [created, setCreated] = useState<Character>()
  const [unlinked, setUnlinked] = useState<Character>()
  // Set once no edits are left to ask about: the API accepted them or deleted the character, or
  // Save had nothing to send.
  const [settled, setSettled] = useState(false)
  const settle = () => setSettled(true)
  const leaveFor = useLeaveFor()
  const linksOrigin = origin.stickerId !== null && linkOrigin
  const create = useCreateCharacter(() => {
    // Closing the tab before the refresh ends would skip the link to the sticker.
    if (!linksOrigin) settle()
  })
  // The API replaces every field it receives, so this reads the profile first. If an edited field
  // changed to something this form has not shown yet, nothing is saved and the result is false.
  const update = useAction(async ({ profile, base, values }: ProfileEdit) => {
    // Read it here: a refetch that gets interrupted resolves with the older profile instead.
    const list = await get('/characters')
    client.setQueryData(charactersQuery.queryKey, list)
    const now = list.find(({ id }) => id === profile.id)
    if (!now) throw new ApiError(404, 'Record not found.')
    if (conflicts(base, values, valuesOf(now), valuesOf(profile)).length > 0) return false
    await post('/characters/update', updateRequest(profile.id, base, values))
    settle()
    return true
  }, profileKeys)
  const bind = useBindStickers()
  const back = returnHref(character, origin)
  const saved = savedValues(character)
  const shown = shownValues(base, values, saved)
  const clashes = clashesWith(saved, base, values)
  const saving = create.isPending || update.isPending || bind.isPending
  const dirty = !same(values, base)
  const unsaved = !same(shown, saved ?? base) || alias.trim() !== ''
  useUnsaved(unsaved && created === undefined && !settled)

  function edit(changes: Partial<CharacterValues>) {
    setBase(rebased(base, values, saved, Object.keys(changes) as CharacterField[]))
    setValues((current) => ({ ...current, ...changes }))
  }

  // A new character opens its own page, unless it was started somewhere else.
  function leave(profile: Character) {
    if (character || origin.stickerId !== null || origin.collectionId !== null) leaveFor(back)
    else leaveFor(routeHref('characters', { character: profile.id }))
  }

  // The sticker the character was started from shows it. If only that link fails, the saved
  // profile stays here with the reason, and the link alone can be tried again.
  function link(profile: Character, stickerId: string) {
    bind.mutateAsync({ characterId: profile.id, stickerIds: [stickerId], mode: 'include' }).then(
      () => leave(profile),
      () => setUnlinked(profile),
    )
  }

  function afterCreate(profile: Character) {
    setCreated(profile)
    if (origin.stickerId === null || !linkOrigin) return leave(profile)
    link(profile, origin.stickerId)
  }

  // Each step of a save waits for a promise. Callbacks given to `mutate` are skipped while
  // SessionGate hides the page, and the form would stay open with edits that are already saved.
  function submit(replace = false) {
    if (!isNamed(shown) || saving || created !== undefined) return
    if (character === undefined) {
      create.mutateAsync(createRequest(values)).then(
        afterCreate,
        () => {}, // Shown as `create.error`.
      )
      return
    }
    if (isUnchanged(updateRequest(character.id, base, values))) {
      settle()
      leave(character)
      return
    }
    if (clashes.length > 0 && !replace) return
    update.mutateAsync({ profile: character, base, values }).then(
      (accepted) => {
        if (accepted) leave(character)
      },
      () => {}, // Shown as `update.error`.
    )
  }

  return {
    character,
    origin,
    values: shown,
    edit,
    alias,
    setAlias,
    // Every field waits during a save, but Enter would still add an alias.
    addAlias() {
      if (saving) return
      edit({ aliases: withAlias(shown, alias) })
      setAlias('')
    },
    removeAlias: (text: string) =>
      edit({ aliases: shown.aliases.filter((value) => value !== text) }),
    toggleCollection: (id: string) =>
      edit({ collectionIds: toggled(shown.collectionIds, id).toSorted() }),
    linkOrigin,
    setLinkOrigin,
    draft,
    applyDraft(result: CharacterDraft, costMicros: number | null) {
      setDraft({ before: shown, costMicros })
      edit(draftedValues(result))
    },
    // Only the drafted fields go back; the name, stickers and collections stay as they are now.
    discardDraft() {
      if (draft === undefined) return
      setValues((current) => withDraft(current, draft.before))
      setDraft(undefined)
    },
    clashes,
    refused: update.data === false,
    // Saves this form's version of the fields that also changed elsewhere.
    keepMine: () => submit(true),
    // Drops this form's version of those fields, so they show the saved one.
    takeSaved() {
      update.reset()
      setValues(reverted(values, base, clashes))
    },
    unlinked,
    linkAgain() {
      if (unlinked === undefined || origin.stickerId === null) return
      link(unlinked, origin.stickerId)
    },
    skipLink() {
      if (unlinked !== undefined) leave(unlinked)
    },
    linking: bind.isPending,
    linkError: bind.error,
    dirty,
    // What leaving would lose: edits the saved profile does not have yet, and an alias typed but
    // not added, which Save leaves out.
    unsaved,
    // Nothing is left to ask about once the API has accepted the form or deleted the character.
    settle,
    named: isNamed(shown),
    saving,
    error: create.error ?? update.error,
    back,
    submit,
  }
}

export type CharacterForm = ReturnType<typeof useCharacterForm>
