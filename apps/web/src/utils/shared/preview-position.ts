// Where a fixed preview card sits, in viewport pixels.
export type PreviewPosition = {
  width: number
  top?: number
  bottom?: number
  left?: number
  right?: number
}

// Where the preview card for an anchor in a side panel floats, such as a character's name. When
// the page beside the panel has room for it, the card sits there level with the anchor: top to
// top in the upper half of the screen, bottom to bottom in the lower half, so it stays on screen
// and covers nothing in the panel. Without that room, as on a phone, it spans the panel inside
// the gap and opens under the anchor in the upper half and over it in the lower half.
export function previewPosition(
  anchor: { top: number; bottom: number },
  panel: { left: number; width: number },
  screen: { width: number; height: number },
  card: { width: number; gap: number },
): PreviewPosition {
  const upper = anchor.top + anchor.bottom < screen.height
  if (panel.left >= card.width + 2 * card.gap) {
    const right = screen.width - panel.left + card.gap
    if (upper) return { width: card.width, right, top: anchor.top }
    return { width: card.width, right, bottom: screen.height - anchor.bottom }
  }
  const across = { width: panel.width - 2 * card.gap, left: panel.left + card.gap }
  const nearby = card.gap / 2
  if (upper) return { ...across, top: anchor.bottom + nearby }
  return { ...across, bottom: screen.height - anchor.top + nearby }
}
