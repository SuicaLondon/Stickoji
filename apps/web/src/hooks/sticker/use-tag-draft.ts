import { useState } from 'react'
import { editsBetween, withEdits, type TagEdits } from '../../utils/sticker/tag-edits'

const none: TagEdits = { added: [], removed: [] }

// Manual tags being edited: the saved list with your edits applied, the tag being typed and
// whether your edits change anything.
export function useTagDraft(saved: string[]) {
  const [edits, setEdits] = useState(none)
  const [input, setInput] = useState('')
  const tags = withEdits(saved, edits)
  // An edit the saved list already has is done, even while others are open. Kept, it would undo a
  // later change to the list.
  const open = editsBetween(saved, tags)
  if (open.added.length < edits.added.length || open.removed.length < edits.removed.length)
    setEdits(open)
  const dirty = open.added.length > 0 || open.removed.length > 0

  const edit = (next: string[]) => setEdits(editsBetween(saved, next))

  function add() {
    const tag = input.trim()
    if (tag !== '' && !tags.includes(tag)) edit([...tags, tag])
    setInput('')
  }

  return {
    tags,
    edits,
    input,
    setInput,
    add,
    remove: (tag: string) => edit(tags.filter((value) => value !== tag)),
    canAdd: input.trim() !== '',
    dirty,
    // The API has your edits. Kept, one that another admin already undid would undo that.
    settle: () => setEdits(none),
  }
}
