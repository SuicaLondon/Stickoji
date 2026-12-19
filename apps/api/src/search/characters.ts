export type VariantFilter = { characterId: string; ids: string[] }
type SearchVariant = { id: string; name: string; aliases: string[]; costume: boolean }
export type SearchCharacter = {
  variants?: SearchVariant[]
  id: string
  name: string
  aliases: string[]
  species: string
}

const normalize = (v: string) => v.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')

// Do not match a short Latin name inside another word. CJK names need no spaces.
function pattern(value: string) {
  const word = '[\\p{Script=Latin}\\p{N}]'
  let source = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (/^[\p{Script=Latin}\p{N}]/u.test(value)) source = '(?<!' + word + ')' + source
  if (/[\p{Script=Latin}\p{N}]$/u.test(value)) source += '(?!' + word + ')'
  return new RegExp(source, 'gu')
}

// A collection prefix may also be the first word of a character's full name.
export function characterQuery(catalog: SearchCharacter[], query: string, collectionName?: string) {
  if (!collectionName) return query
  const prefix = normalize(collectionName) + ' '
  const full = prefix + normalize(query)
  for (const character of catalog) {
    for (const raw of [character.name, ...character.aliases]) {
      const name = normalize(raw)
      if (name.startsWith(prefix) && full.startsWith(name) && pattern(name).test(full))
        return collectionName + ' ' + query
    }
  }
  return query
}

export function matchCharacters(
  catalog: SearchCharacter[],
  query: string,
  selected: string[] = [],
) {
  const names = new Map<string, Set<string>>()
  for (const c of catalog) {
    for (const raw of [c.name, ...c.aliases]) {
      const name = normalize(raw)
      if (!name) continue
      const ids = names.get(name) ?? new Set<string>()
      ids.add(c.id)
      names.set(name, ids)
    }
  }
  let rest = normalize(query)
  const ids = new Set<string>()
  for (const name of [...names.keys()].sort((a, b) => b.length - a.length)) {
    if (!rest.includes(name)) continue
    const next = rest.replace(pattern(name), ' ')
    if (next === rest) continue
    const matches = names.get(name)!
    if (matches.size !== 1)
      return { ids: [], rest: '', ambiguous: true, variants: [] as VariantFilter[] }
    for (const id of matches) ids.add(id)
    rest = next
  }
  // Appearance aliases only apply to an explicit wearer, so a cat query stays independent.
  const variants: VariantFilter[] = []
  const active = catalog.filter(
    (c) => c.variants?.length && (ids.has(c.id) || selected.includes(c.id)),
  )
  for (const c of active) {
    const matches = new Map<string, string[]>()
    for (const variant of c.variants ?? []) {
      for (const raw of [variant.name, ...variant.aliases]) {
        const alias = normalize(raw)
        if (alias) matches.set(alias, [...(matches.get(alias) ?? []), variant.id])
      }
    }
    for (const alias of [...matches.keys()].sort((a, b) => b.length - a.length)) {
      if (!rest.includes(alias)) continue
      const next = rest.replace(pattern(alias), ' ')
      if (next === rest) continue
      variants.push({ characterId: c.id, ids: matches.get(alias)! })
      rest = next
    }
  }
  const cosplay = rest.replace(pattern('cosplay'), ' ')
  if (cosplay !== rest && active.length === 1) {
    const [c] = active
    const costumes = c.variants?.filter((v) => v.costume).map((v) => v.id) ?? []
    if (costumes.length) {
      variants.push({ characterId: c.id, ids: costumes })
      rest = cosplay
    }
  }
  return { ids: [...ids], rest: normalize(rest), ambiguous: false, variants }
}
