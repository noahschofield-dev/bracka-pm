import './StatusBadge.scss'

/** A coloured dot, only decoration: the name always goes with it. */
export function StatusDot({ color }: { color: string | null }) {
  return <span className="status-dot" aria-hidden="true" style={color ? { background: color } : undefined} />
}

/** The dot and the name of a status. The name is text, never HTML, and the colour is never the only cue. */
export default function StatusBadge({ name, color }: { name: string; color: string | null }) {
  return (
    <span className="status-badge">
      <StatusDot color={color} />
      <span className="status-badge__name">{name}</span>
    </span>
  )
}
