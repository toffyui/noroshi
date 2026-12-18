import type { Fire, SmokeColor } from '../../shared/protocol'
import { compile, puffAt, type Schedule } from '../../shared/schedule'
import { hash2, hashString } from './terrain'

// 煙は状態を持たない。「いつ火がついたか」と現在時刻だけから毎フレーム計算するので、
// 途中から見た人にも、全員に同じ形の煙が見える。

const SLOT_MS = 80 // この間隔で煙のつぶが出る
const LIFE_MS = 5200 // つぶが空に消えるまで

const schedules = new WeakMap<Fire, Schedule>()

export function scheduleOf(fire: Fire): Schedule {
  let s = schedules.get(fire)
  if (!s) {
    s = compile(fire.signal)
    schedules.set(fire, s)
  }
  return s
}

export const SMOKE_PALETTE: Record<SmokeColor, { light: string; shade: string; line: string }> = {
  white: { light: '#f7f4ea', shade: '#cdc7b8', line: '#5b564d' },
  black: { light: '#4a4545', shade: '#2a2727', line: '#141212' },
  yellow: { light: '#ecd277', shade: '#c4a548', line: '#6b5420' },
}

/** 風。全員の時計（サーバー時刻）から決まるので、煙はみな同じ向きにたなびく。 */
function windAt(now: number): number {
  return 7 * Math.sin(now / 23000) + 4 * Math.sin(now / 7100 + 1.3)
}

/** 煙の柱のおおよその高さ(px)。タップ判定に使う。 */
export const smokeHeight = (scale: number) => (16 + 34 * (LIFE_MS / 1000)) * scale

export function drawSmoke(
  ctx: CanvasRenderingContext2D,
  fire: Fire,
  baseX: number,
  baseY: number,
  now: number,
  scale: number,
) {
  const age = now - fire.startedAt
  if (age < 0) return
  const schedule = scheduleOf(fire)
  const steady = schedule.steady
  const seed = hashString(fire.id)
  const wind = windAt(now)
  const kMax = Math.floor(age / SLOT_MS)
  const kMin = Math.max(0, Math.ceil((age - LIFE_MS) / SLOT_MS))

  const xs: number[] = []
  const ys: number[] = []
  const rs: number[] = []
  for (let k = kMin; k <= kMax; k++) {
    const size = puffAt(schedule, k * SLOT_MS)
    if (size === 0) continue
    const a = (age - k * SLOT_MS) / 1000
    const u = a / (LIFE_MS / 1000)
    const j1 = hash2(k, seed, 1) - 0.5
    const j2 = hash2(k, seed, 2)
    const j3 = hash2(k, seed, 3)
    const grow = steady ? 5 + 10 * u : 7 + 6 * u
    const fade = u > 0.78 ? (1 - u) / 0.22 : 1 // 最後はしぼんで消える
    xs.push(
      baseX +
        (j1 * (steady ? 6 : 11 * size) + wind * Math.pow(a, 1.25) + Math.sin(a * 1.7 + j2 * 6.28) * 4 * u) * scale,
    )
    ys.push(baseY - (16 + 34 * a + (j2 - 0.5) * 5) * scale)
    rs.push(grow * size * (0.8 + 0.4 * j3) * fade * scale)
  }

  const palette = SMOKE_PALETTE[fire.color]
  const pass = (color: string, dx: number, dy: number, extra: number) => {
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i = 0; i < xs.length; i++) {
      const r = rs[i] + extra
      if (r <= 0.5) continue
      const x = Math.round(xs[i] + dx * rs[i])
      const y = Math.round(ys[i] + dy * rs[i])
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  pass(palette.line, 0, 0, 1.5) // ふちどり
  pass(palette.shade, 0, 0, 0) // かげ
  pass(palette.light, -0.16, -0.2, -1.2) // ひかり
}

/** たき火。u は 1 ドットの大きさ(px)。 */
export function drawCampfire(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, now: number, seed: number) {
  const rect = (dx: number, dy: number, w: number, h: number) =>
    ctx.fillRect(Math.round(x + dx * u), Math.round(y + dy * u), Math.ceil(w * u), Math.ceil(h * u))

  ctx.fillStyle = 'rgba(70, 48, 28, 0.55)'
  ctx.beginPath()
  ctx.ellipse(x, y, 6 * u, 2.6 * u, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#5a3b21'
  rect(-4, -1, 8, 2)
  ctx.fillStyle = '#7a5230'
  rect(-3, -2, 2, 2)
  rect(1, -2, 2, 2)

  const frame = Math.floor(now / 130)
  const h1 = 3 + Math.floor(hash2(frame, seed, 7) * 3)
  const h2 = 2 + Math.floor(hash2(frame, seed, 8) * 2)
  ctx.fillStyle = '#e8502a'
  rect(-2, -2 - h1, 4, h1)
  rect(-3, -4, 6, 2)
  ctx.fillStyle = '#f6a93b'
  rect(-1, -2 - h2, 2, h2)
  ctx.fillStyle = '#fde68a'
  rect(-1, -3, 1, 1)
}
