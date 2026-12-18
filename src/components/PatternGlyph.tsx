import type { Signal, SmokeColor, SmokePattern } from '../../shared/protocol'
import { SMOKE_PALETTE } from '../world/smoke'

const COUNT: Record<SmokePattern, number> = { one: 1, two: 2, three: 3 }

/** 煙の形の小さな絵。まっすぐ＝柱、ぽ＝玉。 */
export function PatternGlyph({ pattern, color }: { pattern: SmokePattern; color: SmokeColor }) {
  const { light, line } = SMOKE_PALETTE[color]
  const style = { background: light, borderColor: line }
  const n = COUNT[pattern]
  return (
    <span className="glyph" aria-hidden="true">
      {n === 0 ? (
        <span className="glyph-column" style={style} />
      ) : (
        Array.from({ length: n }, (_, i) => <span key={i} className="glyph-puff" style={style} />)
      )}
    </span>
  )
}

/** どのあげ方にも使える絵。ことばは大小の玉、じぶん流は不ぞろいの玉。 */
export function SignalGlyph({ signal, color }: { signal: Signal; color: SmokeColor }) {
  if (signal.kind === 'preset') return <PatternGlyph pattern={signal.pattern} color={color} />
  const { light, line } = SMOKE_PALETTE[color]
  const style = { background: light, borderColor: line }
  return (
    <span className="glyph" aria-hidden="true">
      {signal.kind === 'kana' ? (
        <>
          <span className="glyph-puff" style={style} />
          <span className="glyph-puff small" style={style} />
          <span className="glyph-puff small" style={style} />
        </>
      ) : (
        <>
          <span className="glyph-puff wide" style={style} />
          <span className="glyph-puff small" style={style} />
          <span className="glyph-puff" style={style} />
        </>
      )}
    </span>
  )
}
