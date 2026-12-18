import { kanaCode, type Signal } from './protocol.ts'

// どのあげ方も「いつ、どの大きさの玉を出すか」の時間割に直してから煙にする。

export interface Puff {
  start: number
  end: number
  /** 玉の大きさ。1 がふつう、小さい玉は 0.6。 */
  size: number
}

export interface Schedule {
  /** ひとまわりの長さ(ms)。これを繰り返す。 */
  cycle: number
  puffs: Puff[]
  /** 途切れない柱か。 */
  steady: boolean
  /** ことばの場合、各文字を送っている時間帯。 */
  chars: { start: number; end: number }[]
}

const BIG = { on: 380, period: 900, size: 1 }
const SMALL = { on: 190, period: 560, size: 0.6 }
const PRESET_PERIOD = 1250
const PRESET_REST = 2600
const KANA_HALF_GAP = 650 // 行と段のあいだ
const KANA_CHAR_GAP = 2000 // 文字と文字のあいだ
const KANA_REST = 4200 // 文の終わり
const FREE_REST = 2500

export function compile(signal: Signal): Schedule {
  if (signal.kind === 'preset') {
    const n = { one: 1, two: 2, three: 3 }[signal.pattern]
    if (n === 0) return { cycle: 1000, puffs: [{ start: 0, end: 1000, size: 1 }], steady: true, chars: [] }
    const puffs = Array.from({ length: n }, (_, i) => ({
      start: i * PRESET_PERIOD,
      end: i * PRESET_PERIOD + BIG.on,
      size: 1,
    }))
    return { cycle: n * PRESET_PERIOD + PRESET_REST, puffs, steady: false, chars: [] }
  }

  if (signal.kind === 'kana') {
    const puffs: Puff[] = []
    const chars: Schedule['chars'] = []
    let t = 0
    for (const ch of signal.text) {
      const code = kanaCode(ch)
      if (!code) continue
      const start = t
      for (let i = 0; i < code[0]; i++, t += BIG.period) puffs.push({ start: t, end: t + BIG.on, size: BIG.size })
      t += KANA_HALF_GAP
      for (let i = 0; i < code[1]; i++, t += SMALL.period) puffs.push({ start: t, end: t + SMALL.on, size: SMALL.size })
      chars.push({ start, end: t })
      t += KANA_CHAR_GAP
    }
    return { cycle: t - KANA_CHAR_GAP + KANA_REST, puffs, steady: false, chars }
  }

  const puffs: Puff[] = []
  let t = 0
  signal.seq.forEach((d, i) => {
    if (i % 2 === 0) puffs.push({ start: t, end: t + d, size: 1 })
    t += d
  })
  const tailOff = signal.seq.length % 2 === 0 ? signal.seq[signal.seq.length - 1] : 0
  return { cycle: t + Math.max(0, FREE_REST - tailOff), puffs, steady: false, chars: [] }
}

/** その瞬間に出ている玉の大きさ。出ていなければ 0。 */
export function puffAt(s: Schedule, ms: number): number {
  const t = ms % s.cycle
  for (const p of s.puffs) {
    if (t < p.start) return 0
    if (t < p.end) return p.size
  }
  return 0
}

/** ことばの何文字目を送っているか。文字のあいだなら -1。 */
export function charAt(s: Schedule, ms: number): number {
  const t = ms % s.cycle
  return s.chars.findIndex((c) => t >= c.start && t < c.end + 600)
}
