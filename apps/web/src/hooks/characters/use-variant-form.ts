import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ApiError, get, post } from '../../api/client'
import type { Character, Variant } from '../../types/api'
import { same, withFields } from '../../utils/characters/character-form'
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
import { charactersQuery, profileKeys, useCharacters } from './use-characters'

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
  function savedIn(list: Character[] | undefined) {
    const variants = list?.find(({ id }) => id === characterId)?.variants
    const found = variants?.find(({ id }) => id === variant?.id)
    if (found) return variantValues(found)
  }
  const latest = savedIn(characters.data)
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
      // Read it here: a refetch that gets interrupted resolves with the older variant instead.
      const list = await get('/characters')
      client.setQueryData(charactersQuery.queryKey, list)
      const now = savedIn(list)
      if (!now) throw new ApiError(404, 'Record not found.')
      values = followed(values, form.saved, now)
      if (differing(now, form.base, form.saved, values).length > 0) return false
      if (gone.current) return false
    }
    await post('/characters/variants', { characterId, id: variant?.id, ...variantRequest(values) })
    setAccepted(true)
    return true
  }, profileKeys)

  // An onSuccess given to mutate would be skipped while the dashboard is hidden to check the
  // session, and the form would stay open with edits that are already saved.
  useEffect(() => {
    if (save.data) onSaved()
  }, [save.data, onSaved])

  // Saves this form's version, also of the fields that changed elsewhere.
  function keepMine() {
    if (!save.isPending) save.mutate({ base, saved, values })
  }

  return {
    values,
    edit(changes: Partial<VariantValues>) {
      // The form closes once it is saved, so an edit made meanwhile would be lost.
      if (!save.isPending) setValues((current) => ({ ...current, ...changes }))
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
