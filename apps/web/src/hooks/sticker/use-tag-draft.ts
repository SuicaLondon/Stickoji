import { useState } from 'react'

// Manual tags being edited: the draft list, the tag being typed and whether anything changed.
export function useTagDraft(saved: string[]) {
  const [tags, setTags] = useState(saved)
  const [input, setInput] = useState('')

  function add() {
    const tag = input.trim()
    if (tag !== '' && !tags.includes(tag)) setTags([...tags, tag])
    setInput('')
  }

  return {
    tags,
    input,
    setInput,
    add,
    remove: (tag: string) => setTags(tags.filter((value) => value !== tag)),
    canAdd: input.trim() !== '',
    dirty: tags.join('\n') !== saved.join('\n'),
  }
}
