import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge must know the theme's text roles, or it mistakes text-body for a color, and
// its radii, or it keeps both rounded-slot and rounded-control.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'heading', 'title', 'body', 'small', 'label', 'data'],
      radius: ['control', 'slot', 'panel'],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs))
}
