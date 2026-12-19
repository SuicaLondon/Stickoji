import { useState } from 'react'
import { readAmount } from './amount'
import { useReconcileCharge } from './use-usage'

// Settling a held charge needs an amount and the admin's word that billing shows it.
export function useReconcileForm(chargeId: string, onRecorded: (cost: number) => void) {
  const [cost, setCost] = useState('')
  const [verified, setVerified] = useState(false)
  const reconcile = useReconcileCharge(chargeId, onRecorded)
  const micros = readAmount(cost)

  function submit() {
    if (micros !== null && verified && !reconcile.isPending) reconcile.mutate(micros)
  }

  return {
    cost,
    invalid: cost !== '' && micros === null,
    setCost,
    verified,
    setVerified,
    ready: micros !== null && verified,
    submit,
    reconcile,
  }
}
