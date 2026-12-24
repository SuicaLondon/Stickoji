import type { Variant } from '../../types/api'
import { fieldsOf, same, withFields } from './character-form'

// Everything the variant form edits. Text stays as typed until it is sent, and the aliases are
// one line.
export type VariantValues = {
  name: string
  aliases: string
  visualFeatures: string
  costume: boolean
  avatarStickerId: string | null
}

export type VariantField = keyof VariantValues

export const variantValues = (variant: Variant | undefined): VariantValues => ({
  name: variant?.name ?? '',
  aliases: variant?.aliases.join(', ') ?? '',
  visualFeatures: variant?.visualFeatures ?? '',
  costume: variant?.costume ?? false,
  avatarStickerId: variant?.avatarStickerId ?? null,
})

// Every field, since the API replaces them all.
export const variantRequest = (values: VariantValues) => ({
  ...values,
  name: values.name.trim(),
  aliases: [
    ...new Set(
      values.aliases
        .split(/[,，]/u)
        .map((alias) => alias.trim())
        .filter(Boolean),
    ),
  ],
  visualFeatures: values.visualFeatures.trim(),
})

// Fields whose saved value is in none of the other versions, compared as they are sent.
export function differing(saved: VariantValues, ...others: VariantValues[]): VariantField[] {
  const now = variantRequest(saved)
  const known = others.map(variantRequest)
  return fieldsOf(now).filter((field) => known.every((other) => !same(other[field], now[field])))
}

// The form's values once `latest` replaces `saved`: the fields left alone take the new value.
export function followed(values: VariantValues, saved: VariantValues, latest: VariantValues) {
  const edited = differing(saved, values)
  const behind = differing(latest, values).filter((field) => !edited.includes(field))
  return withFields(values, latest, behind)
}
