// The character's species as a small sand tag beside its name, like an entry in a field guide.
export function SpeciesTag({ species }: { species: string }) {
  return (
    <span className="rounded-full bg-sunken px-2 py-0.5 text-label break-words text-muted">
      {species}
    </span>
  )
}
