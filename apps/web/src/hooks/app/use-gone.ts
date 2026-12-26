import { useInsertionEffect, useRef } from 'react'

// Whether the component has left the screen for good. An insertion effect, because <Activity> stops
// every other kind while SessionGate hides the page to check the account.
export function useGone() {
  const gone = useRef(false)
  useInsertionEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])
  return gone
}
