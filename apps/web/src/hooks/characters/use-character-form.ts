import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { post } from '../../api/client'
import type { Character, CharacterDraft, CharacterUpdate } from '../../types/api'
import {
  blankValues,
  createRequest,
  differing,
  draftedValues,
  fieldsOf,
  followed,
  isNamed,
  isUnchanged,
  same,
  updateRequest,
  valuesOf,
  withAlias,
  withDraft,
  withFields,
  type CharacterValues,
} from '../../utils/characters/character-form'
import { toggled } from '../../utils/shared/list'
import { useAction } from '../app/use-action'
import { useGone } from '../app/use-gone'
import { routeHref } from '../app/use-route'
import { useLeaveFor, useUnsaved } from '../app/use-unsaved'
import { profileKeys, readCharacter, useBindStickers, useCreateCharacter } from './use-characters'

// Where a new character was started: a collection's page or a sticker's inspector. The form
// returns there after saving or cancelling.
export type FormOrigin = { collectionId: string | null; stickerId: string | null }

// A draft that filled the form, with the values it replaced, so discarding it restores them.
type AppliedDraft = { before: CharacterValues; costMicros: number | null }

// The changes to save, and the versions of the profile that this form knows.
type ProfileEdit = { request: CharacterUpdate; known: CharacterValues[] }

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

// The profile form for a new character or an existing one. Edits stay in the form until it is
// saved. Fields the admin leaves alone show the saved profile as it refreshes, and an update
// sends only the fields changed here, so a change saved elsewhere meanwhile stays. A field
// changed on both sides is replaced only when the admin says so.
export function useCharacterForm(character: Character | undefined, origin: FormOrigin) {
  const client = useQueryClient()
  const gone = useGone()
  const [values, setValues] = useState(() => initialValues(character, origin))
  // The profile as last saved, and what each field held when its edit began. For a new character
  // both stay as the form opened.
  const [saved, setSaved] = useState(values)
  const [base, setBase] = useState(values)
  let latest = saved
  if (character) latest = valuesOf(character)
  // Only a new saved version moves the fields left alone. Typing back to the text a field started
  // from must not swap it under the cursor, or answer a question that is still open.
  if (!same(latest, saved)) {
    const next = followed(values, saved, latest)
    setValues(next)
    setSaved(latest)
    setBase(withFields(latest, base, differing(latest, next)))
  }
  const clashes = differing(saved, base, values)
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
  const update = useAction(async ({ request, known }: ProfileEdit) => {
    const now = valuesOf(await readCharacter(client, request.id))
    if (differing(now, ...known).some((field) => field in request)) return false
    if (gone.current) return false
    await post('/characters/update', request)
    settle()
    return true
  }, profileKeys)
  const bind = useBindStickers()
  const back = returnHref(character, origin)
  const saving = create.isPending || update.isPending || bind.isPending
  // Typed but not added. Saving would leave it out, so that waits until it is added or cleared.
  const aliasLeft = alias.trim() !== ''
  // A new character is linked to the sticker it started from, unless the admin leaves that out.
  const unsaved = aliasLeft || !linkOrigin || !same(values, saved)
  useUnsaved(unsaved && created === undefined && !settled)

  // `began` is the base from when a longer edit started, such as a choice in a picker. A version
  // saved elsewhere since then is asked about, like one that arrives after the edit.
  function edit(changes: Partial<CharacterValues>, began?: CharacterValues) {
    setValues((current) => ({ ...current, ...changes }))
    if (!began) return
    // Choosing what is saved by now agrees with it, so the next edit starts from there.
    let start = began
    if (same({ ...saved, ...changes }, saved)) start = saved
    setBase((current) => withFields(current, start, fieldsOf(changes)))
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

  // Each step of a save waits for a promise. A callback given to `mutate` never runs once the form
  // is gone, and a new character is linked to its sticker even then.
  function submit(replace = false) {
    if (!isNamed(values) || aliasLeft || saving || created !== undefined) return
    if (character === undefined) {
      create.mutateAsync(createRequest(values)).then(
        afterCreate,
        () => {}, // Shown as `create.error`.
      )
      return
    }
    const request = updateRequest(character.id, saved, values)
    if (isUnchanged(request)) {
      settle()
      leave(character)
      return
    }
    if (clashes.length > 0 && !replace) return
    update.mutateAsync({ request, known: [base, saved, values] }).then(
      (accepted) => {
        if (accepted) leave(character)
      },
      () => {}, // Shown as `update.error`.
    )
  }

  return {
    character,
    origin,
    values,
    // What a picker opened now builds on. A field that shows the saved version starts from that.
    base: withFields(saved, base, differing(saved, values)),
    edit,
    alias,
    setAlias,
    // Every field waits during a save, but Enter would still add an alias.
    addAlias() {
      if (saving) return
      edit({ aliases: withAlias(values, alias) })
      setAlias('')
    },
    removeAlias: (text: string) =>
      edit({ aliases: values.aliases.filter((value) => value !== text) }),
    toggleCollection: (id: string) =>
      edit({ collectionIds: toggled(values.collectionIds, id).toSorted() }),
    linkOrigin,
    setLinkOrigin,
    draft,
    applyDraft(result: CharacterDraft, costMicros: number | null) {
      setDraft({ before: values, costMicros })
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
      setValues(withFields(values, saved, clashes))
      setBase(withFields(base, saved, clashes))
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
    aliasLeft,
    // What leaving would lose: edits the saved profile does not have yet, and an alias typed but
    // not added.
    unsaved,
    // Nothing is left to ask about once the API has accepted the form or deleted the character.
    settle,
    named: isNamed(values),
    saving,
    error: create.error ?? update.error,
    back,
    submit,
  }
}

export type CharacterForm = ReturnType<typeof useCharacterForm>
