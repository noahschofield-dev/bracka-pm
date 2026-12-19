import type { HierarchyMode } from '../../../shared/hierarchy.ts'

// A small picture of how a mode links parents and children. Decoration only: the radio's name and
// description carry the meaning, so it is hidden from screen readers. Colors come from SchemeRules.scss.
const BAR_WIDTH = 64
const BAR_HEIGHT = 14
const ROWS = [6, 29, 52]

export default function ModeDiagram({ mode }: { mode: HierarchyMode }) {
  // Strict and flexible stack three levels. Free shows same-colored bars, each indented a little more.
  const xs = mode === 'free' ? [8, 24, 40] : [8, 8, 8]
  // A link runs from near the left edge of a parent bar down to the middle of its child bar.
  const link = (from: number, to: number) => (
    <path
      key={`${from}-${to}`}
      className="mode-diagram__link"
      d={`M ${xs[from] + 5} ${ROWS[from] + BAR_HEIGHT} V ${ROWS[to] + BAR_HEIGHT / 2} H ${xs[to]}`}
    />
  )
  const right = xs[0] + BAR_WIDTH
  return (
    <svg
      className={`mode-diagram mode-diagram--${mode}`}
      width="120"
      height="72"
      viewBox="0 0 120 72"
      aria-hidden="true"
      focusable="false"
    >
      {link(0, 1)}
      {link(1, 2)}
      {mode === 'flexible' && (
        // The extra link: the top bar is the parent of the bottom one, skipping the middle level.
        <path
          className="mode-diagram__link mode-diagram__link--skip"
          d={`M ${right} ${ROWS[0] + BAR_HEIGHT / 2} H ${right + 10} V ${ROWS[2] + BAR_HEIGHT / 2} H ${right}`}
        />
      )}
      {ROWS.map((y, index) => (
        <rect
          key={y}
          className={`mode-diagram__bar mode-diagram__bar--${index + 1}`}
          x={xs[index]}
          y={y}
          width={BAR_WIDTH}
          height={BAR_HEIGHT}
          rx="3"
        />
      ))}
    </svg>
  )
}
