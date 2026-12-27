import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, post } from '../../api/client'
import type { Character, Variant } from '../../types/api'
import { fieldsOf, same, withFields } from '../../utils/characters/character-form'
import {
  differing,
  followed,
  variantRequest,
  variantValues,
  type VariantValues,
} from '../../utils/characters/variant-form'
import { useAction } from '../app/use-action'
import { useGone } from '../app/use-gone'
import { useUnsaved } from '../app/use-unsaved'
import { profileKeys, readCharacter, useCharacters } from './use-characters'

// The form for a new variant or a saved one. Like the profile form, it shows and keeps what was
// saved elsewhere in every field left alone, and asks about a field changed on both sides.
export function useVariantForm(
  characterId: string,
  variant: Variant | undefined,
  onSaved: () => void,
) {
  const client = useQueryClient()
  const gone = useGone()
  const characters = useCharacters({ refetchOnMount: false })
  const [values, setValues] = useState(() => variantValues(variant))
  // The variant as last saved, and what each field held when its edit began.
  const [saved, setSaved] = useState(values)
  const [base, setBase] = useState(values)
  function savedIn(character: Character | undefined) {
    const found = character?.variants?.find(({ id }) => id === variant?.id)
    if (found) return variantValues(found)
  }
  const latest = savedIn(characters.data?.find(({ id }) => id === characterId))
  // Only a new saved version moves the fields left alone. Typing back to the text a field started
  // from must not swap it under the cursor, or answer a question that is still open.
  if (latest && differing(latest, saved).length > 0) {
    const next = followed(values, saved, latest)
    setValues(next)
    setSaved(latest)
    setBase(withFields(latest, base, differing(latest, next)))
  }
  const clashes = differing(saved, base, values)
  // Set once the API has the variant, before the refresh that ends the save and closes the form.
  const [accepted, setAccepted] = useState(false)
  useUnsaved(!accepted && !same(values, saved))
  const save = useAction(async (form: Record<'base' | 'saved' | 'values', VariantValues>) => {
    let { values } = form
    if (variant) {
      const now = savedIn(await readCharacter(client, characterId))
      if (!now) throw new ApiError(404, 'Record not found.')
      values = followed(values, form.saved, now)
      if (differing(now, form.base, form.saved, values).length > 0) return false
      if (gone.current) return false
    }
    await post('/characters/variants', { characterId, id: variant?.id, ...variantRequest(values) })
    setAccepted(true)
    return true
  }, profileKeys)

  // Saves this form's version, also of the fields that changed elsewhere.
  function keepMine() {
    if (save.isPending) return
    const onSuccess = (done: boolean) => {
      if (done) onSaved()
    }
    save.mutate({ base, saved, values }, { onSuccess })
  }

  return {
    values,
    base: withFields(saved, base, differing(saved, values)),
    // `began` is the base from when a longer edit started, as in the profile form.
    edit(changes: Partial<VariantValues>, began?: VariantValues) {
      // The form closes once it is saved, so an edit made meanwhile would be lost.
      if (save.isPending) return
      setValues((current) => ({ ...current, ...changes }))
      if (!began) return
      let start = began
      if (same({ ...saved, ...changes }, saved)) start = saved
      setBase((current) => withFields(current, start, fieldsOf(changes)))
    },
    clashes,
    refused: save.data === false,
    keepMine,
    // Drops this form's version of those fields, so they show the saved one.
    takeSaved() {
      save.reset()
      setValues(withFields(values, saved, clashes))
      setBase(withFields(base, saved, clashes))
    },
    saving: save.isPending,
    error: save.error,
    submit() {
      if (clashes.length === 0) keepMine()
    },
  }
}
