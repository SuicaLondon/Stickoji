// Work under way with no known size: a bar sweeps along the track, so it never suggests a
// percentage. With reduced motion it holds still and faint; the status text beside it carries
// the state either way.
export function ProgressBar({ label }: { label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="h-1.5 w-full overflow-hidden rounded-full bg-sunken"
    >
      <div className="h-full w-1/3 animate-indeterminate rounded-full bg-info motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
    </div>
  )
}
