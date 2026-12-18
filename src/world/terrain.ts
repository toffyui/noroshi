import { SPAN, onRealMapChange, realBiomeAt } from './realmap'

// 世界の地形。実際の地図をデフォルメして使い、地図が取れないときは空想の地形で代用する。
// どちらもマス目の座標だけから決まるので、全員が同じ景色を見る。

export const CHUNK = 16 // 1 チャンク = 16×16 マス
export const TILE_ART = 16 // 1 マス = 16×16 ドットで描く

export type Biome =
  | 'deep' | 'water' | 'sand' | 'grass' | 'meadow' | 'forest' | 'hill' | 'mountain'
  | 'farm' | 'town' | 'road' | 'rail' | 'mist'

export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h | 0
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = x - xi
  const fy = y - yi
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = hash2(xi, yi, seed)
  const b = hash2(xi + 1, yi, seed)
  const c = hash2(xi, yi + 1, seed)
  const d = hash2(xi + 1, yi + 1, seed)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

function fbm(x: number, y: number, seed: number): number {
  let amp = 0.5
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < 4; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 101)
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return sum / norm
}

export function biomeAt(tx: number, ty: number): Biome {
  const real = realBiomeAt(tx, ty)
  if (real === 'loading') return 'mist'
  if (real) return real === 'land' ? 'grass' : real
  return imaginedBiomeAt(tx, ty)
}

function imaginedBiomeAt(tx: number, ty: number): Biome {
  const e = 0.5 + (fbm(tx / 42, ty / 42, 11) - 0.5) * 1.9
  if (e < 0.2) return 'deep'
  if (e < 0.3) return 'water'
  if (e < 0.335) return 'sand'
  if (e > 0.8) return 'mountain'
  if (e > 0.7) return 'hill'
  const m = fbm(tx / 26, ty / 26, 77)
  if (m > 0.54) return 'forest'
  if (m < 0.4) return 'meadow'
  return 'grass'
}

const C = {
  deep: '#3f7fb5',
  water: '#5596c7',
  wave: '#9ccbe8',
  sand: '#e6d7a3',
  sandDot: '#d2c189',
  grass: '#8cc063',
  grassAlt: '#86ba5d',
  tuft: '#6fa64d',
  forestFloor: '#74ad55',
  canopy: '#3f7d3c',
  canopyLight: '#5a9a4c',
  canopyDark: '#2f6331',
  trunk: '#6b4a2b',
  hill: '#a3b96b',
  hillDark: '#8ea45a',
  rock: '#9a958a',
  rockDark: '#77736a',
  mountain: '#8d8a80',
  mountainDark: '#6c6961',
  snow: '#f4f3ee',
  flowers: ['#f7e36b', '#f29bb5', '#ffffff'],
  mist: '#b7d3a4',
  mistLight: '#c6dcb6',
  farm: '#c2c66a',
  farmRow: '#9fab4e',
  townGround: '#d8cfae',
  wall: '#f3ead2',
  wallShade: '#d6c9a8',
  door: '#6b4a2b',
  roofs: [
    ['#c8553d', '#9d3a28'],
    ['#4f7cac', '#375a80'],
    ['#8a5a3c', '#65402a'],
    ['#5c8a5a', '#416a44'],
  ],
  path: '#c9c3b8',
  pathEdge: '#a39c90',
  railBed: '#a39c8f',
  railTie: '#5f4a36',
  railSteel: '#3f3a36',
}

/** 道や線路を、となりのマスとつながる形に描く。 */
function drawTrack(
  rect: (x: number, y: number, w: number, h: number) => void,
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  kind: 'road' | 'rail',
) {
  const same = (dx: number, dy: number) => biomeAt(tx + dx, ty + dy) === kind
  const n = same(0, -1)
  const e = same(1, 0)
  const s = same(0, 1)
  const w = same(-1, 0)
  const lo = kind === 'road' ? 4 : 5
  const size = 16 - lo * 2
  const pieces: [number, number, number, number][] = [[lo, lo, size, size]]
  if (n) pieces.push([lo, 0, size, lo])
  if (s) pieces.push([lo, 16 - lo, size, lo])
  if (w) pieces.push([0, lo, lo, size])
  if (e) pieces.push([16 - lo, lo, lo, size])
  // ななめにしかつながらないときは、角へ伸ばす
  for (const [dx, dy, a, b] of [[1, -1, n, e], [1, 1, s, e], [-1, 1, s, w], [-1, -1, n, w]] as const) {
    if (a || b || !same(dx, dy)) continue
    pieces.push([dx > 0 ? 16 - lo - 1 : 0, dy > 0 ? 16 - lo - 1 : 0, lo + 1, lo + 1])
  }
  if (kind === 'road') {
    ctx.fillStyle = C.pathEdge
    for (const [x, y, pw, ph] of pieces) rect(x, y + 1, pw, ph)
    ctx.fillStyle = C.path
    for (const [x, y, pw, ph] of pieces) rect(x, y, pw, ph)
  } else {
    ctx.fillStyle = C.railBed
    for (const [x, y, pw, ph] of pieces) rect(x, y, pw, ph)
    ctx.fillStyle = C.railTie
    const vertical = (n || s) && !(e || w)
    for (let i = 1; i < 16; i += 4) vertical ? rect(lo, i, size, 1) : rect(i, lo, 1, size)
    ctx.fillStyle = C.railSteel
    if (vertical) {
      rect(lo + 1, 0, 1, 16)
      rect(15 - lo - 1, 0, 1, 16)
    } else {
      rect(0, lo + 1, 16, 1)
      rect(0, 15 - lo - 1, 16, 1)
    }
  }
}

function drawTile(ctx: CanvasRenderingContext2D, tx: number, ty: number, px: number, py: number) {
  const biome = biomeAt(tx, ty)
  const r = (n: number) => hash2(tx, ty, n)
  const rect = (x: number, y: number, w: number, h: number) => ctx.fillRect(px + x, py + y, w, h)

  switch (biome) {
    case 'deep':
    case 'water': {
      ctx.fillStyle = biome === 'deep' ? C.deep : C.water
      rect(0, 0, 16, 16)
      if (r(1) < 0.45) {
        ctx.fillStyle = C.wave
        const x = Math.floor(r(2) * 9) + 1
        const y = Math.floor(r(3) * 12) + 2
        rect(x, y, 4, 1)
        rect(x + 3, y + 1, 3, 1)
      }
      break
    }
    case 'sand': {
      ctx.fillStyle = C.sand
      rect(0, 0, 16, 16)
      ctx.fillStyle = C.sandDot
      rect(Math.floor(r(1) * 14), Math.floor(r(2) * 14), 1, 1)
      rect(Math.floor(r(3) * 14), Math.floor(r(4) * 14), 2, 1)
      break
    }
    case 'grass':
    case 'meadow': {
      ctx.fillStyle = (tx + ty) % 2 === 0 ? C.grass : C.grassAlt
      rect(0, 0, 16, 16)
      if (r(1) < 0.5) {
        ctx.fillStyle = C.tuft
        const x = Math.floor(r(2) * 11) + 1
        const y = Math.floor(r(3) * 11) + 2
        rect(x, y, 1, 2)
        rect(x + 2, y - 1, 1, 3)
        rect(x + 4, y, 1, 2)
      }
      if (biome === 'meadow') {
        const n = 1 + Math.floor(r(4) * 3)
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = C.flowers[Math.floor(r(10 + i) * C.flowers.length)]
          rect(Math.floor(r(20 + i) * 13) + 1, Math.floor(r(30 + i) * 13) + 1, 2, 2)
        }
      }
      break
    }
    case 'forest': {
      ctx.fillStyle = C.forestFloor
      rect(0, 0, 16, 16)
      const ox = Math.floor(r(1) * 3) - 1
      const oy = Math.floor(r(2) * 2)
      if (r(3) < 0.8) {
        ctx.fillStyle = C.trunk
        rect(7 + ox, 11 + oy, 2, 3)
        ctx.fillStyle = C.canopyDark
        rect(3 + ox, 3 + oy, 10, 9)
        rect(2 + ox, 5 + oy, 12, 5)
        ctx.fillStyle = C.canopy
        rect(3 + ox, 2 + oy, 10, 8)
        rect(2 + ox, 4 + oy, 12, 5)
        rect(5 + ox, 1 + oy, 6, 1)
        ctx.fillStyle = C.canopyLight
        rect(5 + ox, 3 + oy, 3, 2)
        rect(4 + ox, 5 + oy, 1, 1)
      } else {
        ctx.fillStyle = C.canopy
        rect(5 + ox, 8, 6, 4)
        rect(6 + ox, 7, 4, 1)
        ctx.fillStyle = C.canopyLight
        rect(6 + ox, 8, 2, 1)
      }
      break
    }
    case 'hill': {
      ctx.fillStyle = (tx + ty) % 2 === 0 ? C.hill : C.hillDark
      rect(0, 0, 16, 16)
      if (r(1) < 0.4) {
        const x = Math.floor(r(2) * 9) + 2
        const y = Math.floor(r(3) * 8) + 4
        ctx.fillStyle = C.rockDark
        rect(x, y + 1, 5, 3)
        ctx.fillStyle = C.rock
        rect(x, y, 4, 3)
      }
      break
    }
    case 'mist': {
      ctx.fillStyle = C.mist
      rect(0, 0, 16, 16)
      ctx.fillStyle = C.mistLight
      rect(((tx * 5 + ty * 3) % 4) * 4, 6, 6, 2)
      break
    }
    case 'farm': {
      ctx.fillStyle = C.farm
      rect(0, 0, 16, 16)
      ctx.fillStyle = C.farmRow
      for (let y = 2; y < 16; y += 4) rect(0, y, 16, 1)
      break
    }
    case 'town': {
      ctx.fillStyle = C.townGround
      rect(0, 0, 16, 16)
      // 家はまばらに。町は「地面の色」で分かれば十分
      if (r(1) < 0.09) {
        const [roof, roofDark] = C.roofs[Math.floor(r(2) * C.roofs.length)]
        const ox = Math.floor(r(3) * 3)
        ctx.fillStyle = C.wallShade
        rect(3 + ox, 8, 9, 6)
        ctx.fillStyle = C.wall
        rect(3 + ox, 8, 8, 5)
        ctx.fillStyle = C.door
        rect(6 + ox, 10, 2, 3)
        ctx.fillStyle = roofDark
        rect(2 + ox, 4, 11, 5)
        ctx.fillStyle = roof
        rect(2 + ox, 3, 11, 4)
        rect(4 + ox, 2, 7, 1)
      } else if (r(4) < 0.05) {
        ctx.fillStyle = C.trunk
        rect(7, 10, 2, 3)
        ctx.fillStyle = C.canopy
        rect(4, 4, 8, 7)
        ctx.fillStyle = C.canopyLight
        rect(6, 5, 2, 2)
      } else if (r(4) < 0.4) {
        ctx.fillStyle = C.wallShade
        rect(Math.floor(r(5) * 12) + 1, Math.floor(r(6) * 12) + 1, 2, 1)
      }
      break
    }
    case 'road':
    case 'rail': {
      // 町なかでは地面を町の色に合わせる
      const inTown = [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => biomeAt(tx + dx, ty + dy) === 'town')
      ctx.fillStyle = inTown ? C.townGround : (tx + ty) % 2 === 0 ? C.grass : C.grassAlt
      rect(0, 0, 16, 16)
      drawTrack(rect, ctx, tx, ty, biome)
      break
    }
    case 'mountain': {
      ctx.fillStyle = C.hillDark
      rect(0, 0, 16, 16)
      const ox = Math.floor(r(1) * 3) - 1
      for (let row = 0; row < 13; row++) {
        const half = Math.floor(row / 2) + 1
        const y = 2 + row
        ctx.fillStyle = row < 4 ? C.snow : C.mountain
        rect(8 + ox - half, y, half, 1)
        ctx.fillStyle = row < 3 ? C.snow : C.mountainDark
        rect(8 + ox, y, half, 1)
      }
      break
    }
  }
}

const cache = new Map<string, HTMLCanvasElement>()

// 地図が届いたら、その範囲（と、道をつなぐために一回り外側）を描き直す
onRealMapChange((sx, sy) => {
  const per = SPAN / CHUNK
  for (let cy = sy * per - 1; cy <= (sy + 1) * per; cy++) {
    for (let cx = sx * per - 1; cx <= (sx + 1) * per; cx++) cache.delete(`${cx},${cy}`)
  }
})
const CACHE_LIMIT = 260

/** 描画済みチャンクを返す。未生成で create=false なら null。 */
export function getChunk(cx: number, cy: number, create: boolean): HTMLCanvasElement | null {
  const key = `${cx},${cy}`
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  if (!create) return null

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = CHUNK * TILE_ART
  const ctx = canvas.getContext('2d')!
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      drawTile(ctx, cx * CHUNK + i, cy * CHUNK + j, i * TILE_ART, j * TILE_ART)
    }
  }
  cache.set(key, canvas)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  return canvas
}
