export function normalize(text: string) {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ')
}

export function collectionPrefix(name: string) {
  return normalize(name).toLowerCase()
}

// Match the longest complete name before checking subscriptions. A longer name may
// point to a collection the sender has not joined, even when they joined a shorter one.
export function parseQuery<Collection extends { name: string }>(
  text: string,
  collections: readonly Collection[],
) {
  const words = normalize(text).split(' ')
  const folded = words.map((word) => word.toLowerCase())
  let target: Collection | undefined
  let length = 0
  for (const collection of collections) {
    const prefix = collectionPrefix(collection.name).split(' ')
    if (prefix.length <= length || !prefix.every((word, i) => word === folded[i])) continue
    target = collection
    length = prefix.length
  }
  return { target, keyword: words.slice(length).join(' ') }
}
