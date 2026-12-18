import { useRef, useState } from 'react'
import {
  COLOR_INFO,
  FREE_MAX_MS,
  FREE_MAX_STEPS,
  KANA_MAX,
  MEANINGS,
  PATTERN_INFO,
  SMOKE_COLORS,
  SMOKE_PATTERNS,
  kanaCode,
  normalizeKana,
  type Signal,
  type SmokeColor,
  type SmokePattern,
} from '../../shared/protocol'
import { compile } from '../../shared/schedule'
import { SMOKE_PALETTE } from '../world/smoke'
import { PatternGlyph } from './PatternGlyph'

type Mode = Signal['kind']

const MODES: { id: Mode; label: string }[] = [
  { id: 'preset', label: 'きまり文句' },
  { id: 'kana', label: 'ことば' },
  { id: 'free', label: 'じぶん流' },
]

interface Props {
  onLight(color: SmokeColor, signal: Signal): void
  onClose(): void
}

export function ComposeSheet({ onLight, onClose }: Props) {
  const [mode, setMode] = useState<Mode>('preset')
  const [color, setColor] = useState<SmokeColor>('white')
  const [pattern, setPattern] = useState<SmokePattern>('one')
  const [input, setInput] = useState('')
  const [seq, setSeq] = useState<number[]>([])

  const kana = normalizeKana(input)

  // じぶん流の録音。押している間が「煙」、離している間が「ふた」。
  const rec = useRef<{ start: number; last: number; down: boolean } | null>(null)
  const [pressing, setPressing] = useState(false)
  const full = seq.length >= FREE_MAX_STEPS || seq.reduce((a, b) => a + b, 0) >= FREE_MAX_MS
  const press = () => {
    if (full) return
    const now = performance.now()
    const r = rec.current
    if (!r) rec.current = { start: now, last: now, down: true }
    else if (!r.down) {
      const gap = Math.max(60, now - r.last)
      setSeq((s) => [...s, gap])
      r.last = now
      r.down = true
    }
    setPressing(true)
  }
  const release = () => {
    const r = rec.current
    if (!r?.down) return
    const now = performance.now()
    const used = seq.reduce((a, b) => a + b, 0)
    const held = Math.max(60, Math.min(now - r.last, FREE_MAX_MS - used))
    setSeq((s) => [...s, held])
    r.last = now
    r.down = false
    setPressing(false)
  }
  const resetFree = () => {
    rec.current = null
    setSeq([])
    setPressing(false)
  }

  let signal: Signal | null = null
  if (mode === 'preset') signal = { kind: 'preset', pattern }
  else if (mode === 'kana') signal = kana.text ? { kind: 'kana', text: kana.text } : null
  else if (seq.length > 0 && !pressing) signal = { kind: 'free', seq: seq.length % 2 === 0 ? seq.slice(0, -1) : seq }

  const meaning =
    mode === 'preset'
      ? `「${MEANINGS[pattern].short}」`
      : mode === 'kana'
        ? kana.text
          ? `「${kana.text}」`
          : '（まだ空っぽ）'
        : ''
  const seconds = signal ? Math.round(compile(signal).cycle / 1000) : 0
  const freeTotal = Math.max(1, seq.reduce((a, b) => a + b, 0))

  return (
    <div className="scrim" onClick={onClose}>
      <div className="paper sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>のろしをあげる</h2>
          <button className="icon-close" onClick={onClose} aria-label="閉じる">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
            </svg>
          </button>
        </div>

        <div className="tabs" role="tablist">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={m.id === mode}
              className={`tab ${m.id === mode ? 'on' : ''}`}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <h3>
          <span className="num">1</span>燃やすもの<small>煙の色が変わる</small>
        </h3>
        <div className="choices three">
          {SMOKE_COLORS.map((c) => (
            <button key={c} className={`choice ${c === color ? 'on' : ''}`} onClick={() => setColor(c)}>
              <span className="swatch" style={{ background: SMOKE_PALETTE[c].light, borderColor: SMOKE_PALETTE[c].line }} />
              <b>{COLOR_INFO[c].fuel}</b>
              <span>{COLOR_INFO[c].name}</span>
            </button>
          ))}
        </div>

        {mode === 'preset' && (
          <>
            <h3>
              <span className="num">2</span>あげ方<small>煙の玉の数で意味が決まる</small>
            </h3>
            <div className="choices three">
              {SMOKE_PATTERNS.map((p) => (
                <button key={p} className={`choice ${p === pattern ? 'on' : ''}`} onClick={() => setPattern(p)}>
                  <PatternGlyph pattern={p} color={color} />
                  <b>{PATTERN_INFO[p].name}</b>
                </button>
              ))}
            </div>
            <p className="how">
              {PATTERN_INFO[pattern].how}。平安時代の決まりでは「{MEANINGS[pattern].detail}」の合図でした。
            </p>
          </>
        )}

        {mode === 'kana' && (
          <>
            <h3>
              <span className="num">2</span>ことば<small>ひらがな{KANA_MAX}文字まで</small>
            </h3>
            <input
              className="field"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="のみにいこう"
              maxLength={30}
              autoFocus
              aria-label="煙で送ることば"
            />
            {kana.text && (
              <div className="codes">
                {[...kana.text].map((ch, i) => {
                  const [big, small] = kanaCode(ch)!
                  return (
                    <span key={i} className="code">
                      <b>{ch}</b>
                      大{big}・小{small}
                    </span>
                  )
                })}
              </div>
            )}
            <p className="how">
              1文字ずつ、大きい玉（行）と小さい玉（段）の数で送ります。
              {kana.plain && '濁点や小さい字は煙にのらないので、落としました。'}
              {kana.dropped && 'ひらがな以外と、長すぎるぶんは送れません。'}
            </p>
          </>
        )}

        {mode === 'free' && (
          <>
            <h3>
              <span className="num">2</span>じぶんで煙をあやつる<small>最長{FREE_MAX_MS / 1000}秒</small>
            </h3>
            <p className="how">
              煙の長さも間も、自由に決められます。友だちと決めた合図でも、自分で考えた文字でも。
            </p>
            <button
              className={`pad ${pressing ? 'down' : ''}`}
              disabled={full && !pressing}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                press()
              }}
              onPointerUp={release}
              onPointerCancel={release}
              onKeyDown={(e) => {
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press()
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') release()
              }}
            >
              {pressing ? '煙が出ています…' : full ? '録れました' : seq.length > 0 ? '録れました（つづけて押せます）' : 'ここを押している間、煙が出ます'}
            </button>
            {seq.length > 0 && (
              <p className="timeline-label">
                あなたの煙のリズム
                {signal && <small>ひとまわり 約{seconds}秒</small>}
              </p>
            )}
            <div className="timeline" aria-hidden="true" hidden={seq.length === 0}>
              {seq.map((d, i) => (
                <span
                  key={i}
                  className={i % 2 === 0 ? 'smoke' : 'gap'}
                  style={{
                    flexGrow: d / freeTotal,
                    background: i % 2 === 0 ? SMOKE_PALETTE[color].light : undefined,
                    borderColor: SMOKE_PALETTE[color].line,
                  }}
                />
              ))}
            </div>
            <p className="how">
              毛布で焚き火にふたをする気持ちで、押したり離したり。録ったリズムが、燃えつきるまでくり返されます。
              {seq.length > 0 && (
                <button className="link" onClick={resetFree}>
                  やりなおす
                </button>
              )}
            </p>
          </>
        )}

        {mode !== 'free' && (
          <div className="preview">
            <small>このあげ方の意味</small>
            <strong>{meaning}</strong>
            {signal && mode === 'kana' && <small>ひとまわり 約{seconds}秒</small>}
          </div>
        )}

        <div className="sheet-actions">
          <button className="btn primary big" disabled={!signal} onClick={() => signal && onLight(color, signal)}>
            火をつける
          </button>
        </div>
        <p className="fineprint">のろしは5分で燃えつきます。相手には煙しか見えません。</p>
      </div>
    </div>
  )
}
