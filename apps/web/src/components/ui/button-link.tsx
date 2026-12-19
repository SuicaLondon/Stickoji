import type { ComponentPropsWithRef } from 'react'
import { buttonStyle, type ButtonLook } from '../../utils/shared/button-style'

// A link that stands in a row of buttons and looks like one of them.
export function ButtonLink({
  variant,
  size,
  className,
  ...rest
}: ComponentPropsWithRef<'a'> & ButtonLook) {
  return <a className={buttonStyle({ variant, size, className })} {...rest} />
}
