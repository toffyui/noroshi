// クライアントと中継サーバーで共有する、のろしのことばと通信の型。

export const SMOKE_COLORS = ['white', 'black', 'yellow'] as const
export type SmokeColor = (typeof SMOKE_COLORS)[number]

export const SMOKE_PATTERNS = ['one', 'two', 'three'] as const
export type SmokePattern = (typeof SMOKE_PATTERNS)[number]

/** 世界のマス目。Web メルカトルの zoom 17 相当（日本付近で 1 マス ≒ 250m）。 */
export const TILE_ZOOM = 17
export const TILE_COUNT = 2 ** TILE_ZOOM

/** 「近く」を数える単位。約 3km 四方。 */
export const REGION_TILES = 12

/** のろしは 5 分で燃えつきる。 */
export const FIRE_TTL_MS = 5 * 60 * 1000

/**
 * のろしのあげ方は 3 通り。
 * - preset: きまり文句（色 × 玉の数）
 * - kana:   ことば。かな 1 文字を「大きい玉＝行、小さい玉＝段」で送る
 * - free:   じぶん流。煙を出す・止めるの長さ(ms)を交互に並べたもの
 */
export type Signal =
  | { kind: 'preset'; pattern: SmokePattern }
  | { kind: 'kana'; text: string }
  | { kind: 'free'; seq: number[] }

export interface Fire {
  id: string
  tx: number
  ty: number
  color: SmokeColor
  signal: Signal
  startedAt: number
  expiresAt: number
}

export type ClientMsg =
  | { type: 'hello'; key: string }
  | { type: 'here'; rx: number; ry: number }
  | { type: 'raise'; tx: number; ty: number; color: SmokeColor; signal: Signal }
  | { type: 'douse' }

export type ServerMsg =
  | { type: 'welcome'; id: string; now: number; fires: Fire[]; count: number }
  | { type: 'fire'; fire: Fire }
  | { type: 'douse'; id: string }
  | { type: 'count'; count: number }
  | { type: 'near'; count: number }

export const isColor = (v: unknown): v is SmokeColor => SMOKE_COLORS.includes(v as SmokeColor)
export const isPattern = (v: unknown): v is SmokePattern => SMOKE_PATTERNS.includes(v as SmokePattern)

/**
 * 色は見た目だけ。何を燃やすかで決まる。
 * ヨモギとワラは古代の烽、松と硫黄は忍術書『萬川集海』などに出てくるのろしの材料。
 * 「どれが何色か」は史料になく、燃やしたときの性質から当てはめた。
 */
export const COLOR_INFO: Record<SmokeColor, { name: string; fuel: string }> = {
  white: { name: '白い煙', fuel: 'ヨモギとワラ' },
  black: { name: '黒い煙', fuel: '松' },
  yellow: { name: '黄色い煙', fuel: '硫黄' },
}

/** あげ方。意味は煙の玉の数だけで決まる（色では変わらない）。 */
export const PATTERN_INFO: Record<SmokePattern, { name: string; how: string }> = {
  one: { name: 'ぽ', how: '毛布でふたをして、ひと玉ずつ' },
  two: { name: 'ぽぽ', how: 'ふた玉ずつ' },
  three: { name: 'ぽぽぽ', how: 'み玉ずつ' },
}

// 『延喜式』兵部省にある、大宰府管内の烽（とぶひ）の決まりそのまま。
// 「明知使船、不問客主、挙烽一炬。若知賊者放両炬。二百艘已上放三炬」
export const MEANINGS: Record<SmokePattern, { short: string; detail: string }> = {
  one: { short: '客が来た', detail: '使いの船が来た（よその国の使いでも、味方でも）' },
  two: { short: '敵が来た', detail: '賊が来た' },
  three: { short: '大軍が来た', detail: '敵の船が200艘以上' },
}

// ---- ことば（かな） ----

/** 五十音の表。行＝大きい玉の数、段＝小さい玉の数。全角空白は空き。 */
export const KANA_ROWS = [
  'あいうえお',
  'かきくけこ',
  'さしすせそ',
  'たちつてと',
  'なにぬねの',
  'はひふへほ',
  'まみむめも',
  'や　ゆ　よ',
  'らりるれろ',
  'わをんー　',
]
export const KANA_MAX = 10

const KANA_CODES = new Map<string, [number, number]>()
KANA_ROWS.forEach((row, r) =>
  [...row].forEach((ch, c) => {
    if (ch !== '　') KANA_CODES.set(ch, [r + 1, c + 1])
  }),
)

/** かな 1 文字 → [大きい玉の数, 小さい玉の数]。送れない文字は null。 */
export const kanaCode = (ch: string) => KANA_CODES.get(ch) ?? null

const SMALL_KANA: Record<string, string> = {
  ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ',
}

/**
 * 入力を、煙で送れるかなに直す。カタカナはひらがなに、小さい字は大きく、
 * 濁点・半濁点は落とす（煙にはのらない）。送れない文字は捨てる。
 */
export function normalizeKana(input: string): { text: string; dropped: boolean; plain: boolean } {
  let text = ''
  let dropped = false
  let plain = false
  for (let ch of input.trim()) {
    const code = ch.codePointAt(0)!
    if (code >= 0x30a1 && code <= 0x30f6) ch = String.fromCodePoint(code - 0x60)
    const base = ch.normalize('NFD')[0]
    if (base !== ch) plain = true
    ch = SMALL_KANA[base] ?? base
    if (SMALL_KANA[base]) plain = true
    if (KANA_CODES.has(ch)) text += ch
    else dropped = true
  }
  const chars = [...text]
  if (chars.length > KANA_MAX) dropped = true
  return { text: chars.slice(0, KANA_MAX).join(''), dropped, plain }
}

// ---- じぶん流 ----

export const FREE_MAX_STEPS = 100
export const FREE_MAX_MS = 30_000
const FREE_MIN_STEP = 60

/** 外から来た値を、正しい Signal として読む。おかしければ null。 */
export function parseSignal(v: unknown): Signal | null {
  if (typeof v !== 'object' || v === null) return null
  const s = v as Record<string, unknown>
  if (s.kind === 'preset') return isPattern(s.pattern) ? { kind: 'preset', pattern: s.pattern } : null
  if (s.kind === 'kana') {
    if (typeof s.text !== 'string' || s.text.length > KANA_MAX * 2) return null
    const chars = [...s.text]
    if (chars.length < 1 || chars.length > KANA_MAX || !chars.every((ch) => KANA_CODES.has(ch))) return null
    return { kind: 'kana', text: s.text }
  }
  if (s.kind === 'free') {
    const seq = s.seq
    if (!Array.isArray(seq) || seq.length < 1 || seq.length > FREE_MAX_STEPS) return null
    let total = 0
    for (const d of seq) {
      if (typeof d !== 'number' || !Number.isFinite(d) || d < FREE_MIN_STEP || d > FREE_MAX_MS) return null
      total += d
    }
    if (total > FREE_MAX_MS + 500) return null
    return { kind: 'free', seq: seq.map((d) => Math.round(d)) }
  }
  return null
}

/** 読み取れる意味。じぶん流は本人にしか分からないので null。 */
export function meaningOf(f: Pick<Fire, 'color' | 'signal'>): string | null {
  if (f.signal.kind === 'preset') return MEANINGS[f.signal.pattern].short
  if (f.signal.kind === 'kana') return f.signal.text
  return null
}

export function styleName(signal: Signal): string {
  if (signal.kind === 'preset') return PATTERN_INFO[signal.pattern].name
  return signal.kind === 'kana' ? 'ことば' : 'じぶん流'
}
