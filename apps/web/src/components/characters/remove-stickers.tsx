import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Character } from '../../types/api'
import type { Appearance } from '../../utils/characters/character-entries'
import { Button } from '../ui/button'
import { RemoveStickersDialog } from './remove-stickers-dialog'

// Opens a choice of stickers to take the character off at once. It is its own action, apart from
// unlinking a collection, so stickers never lose a character by accident.
export function RemoveStickers({
  character,
  appearances,
  size = 'sm',
  onDone,
}: {
  character: Character
  appearances: Appearance[]
  size?: 'sm' | 'md'
  onDone?: (count: number) => void
}) {
  const { messages } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size={size} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {messages.characters.remove.action}
      </Button>
      {open && (
        <RemoveStickersDialog
          character={character}
          appearances={appearances}
          onDone={onDone}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
