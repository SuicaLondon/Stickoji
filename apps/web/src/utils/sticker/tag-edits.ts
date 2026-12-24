// What one admin changed in a sticker's manual tags, kept apart from the saved list so it can be
// applied to whatever the list has become since.
export type TagEdits = { added: string[]; removed: string[] }

export const withEdits = (saved: string[], { added, removed }: TagEdits) => [
  ...saved.filter((tag) => !removed.includes(tag)),
  ...added.filter((tag) => !saved.includes(tag)),
]

export const editsBetween = (saved: string[], shown: string[]): TagEdits => ({
  added: shown.filter((tag) => !saved.includes(tag)),
  removed: saved.filter((tag) => !shown.includes(tag)),
})
