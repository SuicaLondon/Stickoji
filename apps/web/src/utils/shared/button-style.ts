import { cn } from './cn'

// Pill controls. Primary is the album cover red, one per screen; danger stays outlined.
const variants = {
  primary:
    'border-cover bg-cover text-paper shadow-page hover:border-cover-hover hover:bg-cover-hover disabled:border-line-strong disabled:bg-sunken disabled:text-faint disabled:shadow-none',
  secondary: 'border-line-strong bg-paper text-ink hover:bg-sunken',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-sunken hover:text-ink',
  danger: 'border-danger/45 bg-paper text-danger hover:bg-danger-soft',
}

// Controls that share a row share a size. The icon sizes are square, so a lone mark sits in the
// middle of its circle: `icon` beside small buttons, `corner` on a sticker's slot.
const sizes = {
  md: 'h-10 px-4 text-body',
  sm: 'h-8 px-3 text-small',
  icon: 'size-8',
  corner: 'size-6',
}

export type ButtonLook = {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  className?: string
}

// Buttons and links that act as buttons look the same.
export const buttonStyle = ({ variant = 'secondary', size = 'md', className }: ButtonLook) =>
  cn(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border font-bold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 in-aria-disabled:cursor-not-allowed in-aria-disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    sizes[size],
    variants[variant],
    className,
  )
