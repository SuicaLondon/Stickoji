// A proposal or revision written by hand records "manual" as its model and prompt version.
export const isManual = (model: string) => model === 'manual'

// The model and prompt version that wrote an analysis, or nothing for a manual correction.
export function modelOf(model: string, promptVersion: string) {
  if (isManual(model)) return undefined
  return `${model} · ${promptVersion}`
}
