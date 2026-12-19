// Adds the item when it is missing and removes it when it is present.
export function toggled<T>(items: T[], item: T) {
  if (items.includes(item)) return items.filter((value) => value !== item)
  return [...items, item]
}
