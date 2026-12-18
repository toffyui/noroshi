import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { TILE_COUNT } from '../../shared/protocol'

// 実際の地図（OpenStreetMap 由来のベクタータイル）を、世界のマス目に荒く写しとる。
// 地図タイル 1 枚(zoom 12) = 32×32 マス。海・川・森・公園・畑・町・街道・線路・山だけを拾う。

export type RealBiome =
  | 'land' | 'forest' | 'meadow' | 'farm' | 'sand' | 'water' | 'deep' | 'town' | 'road' | 'rail' | 'hill' | 'mountain'

const SOURCE = 'https://tiles.openfreemap.org/planet'
const SOURCE_ZOOM = 12
export const SPAN = 32 // 地図タイル 1 枚あたりのマス数
const CELL = 8 // 1 マスを何ピクセルで下描きするか
const RES = SPAN * CELL
const MAX_PARALLEL = 4

// 下描きに使う色。マスの中心の色を見て、いちばん近いものに分類する。
const PAINT: Record<RealBiome, [number, number, number]> = {
  land: [0, 0, 0],
  forest: [0, 255, 0],
  meadow: [255, 255, 0],
  farm: [128, 128, 0],
  sand: [255, 128, 0],
  water: [0, 0, 255],
  deep: [0, 255, 255],
  town: [255, 0, 255],
  road: [255, 0, 0],
  rail: [255, 255, 255],
  hill: [128, 128, 128],
  mountain: [128, 0, 0],
}
const BIOMES = Object.keys(PAINT) as RealBiome[]
const css = (b: RealBiome) => `rgb(${PAINT[b].join(',')})`

const LANDCOVER: Record<string, RealBiome> = {
  wood: 'forest',
  grass: 'meadow',
  wetland: 'meadow',
  farmland: 'farm',
  sand: 'sand',
  rock: 'hill',
  ice: 'mountain',
}
const TOWN_LANDUSE = new Set(['residential', 'commercial', 'retail', 'industrial'])
const TOWN_ROADS = new Set(['minor', 'tertiary', 'secondary', 'primary', 'trunk'])
const HIGHWAYS = new Set(['motorway']) // 街道は高速道路だけ。国道まで描くと網の目になる
const PLACE_CLASSES = new Set(['city', 'town', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood'])

interface Place {
  tx: number
  ty: number
  name: string
}
interface Loaded {
  grid: Uint8Array
  places: Place[]
}

const tiles = new Map<string, Loaded | 'loading' | 'failed'>()
const listeners = new Set<(sx: number, sy: number) => void>()
const queue: (() => Promise<void>)[] = []
let running = 0
let template: Promise<string> | null = null

/** 地図タイルが届いた（または諦めた）ときに呼ばれる。描き直しに使う。 */
export function onRealMapChange(fn: (sx: number, sy: number) => void) {
  listeners.add(fn)
}

function tileUrlTemplate(): Promise<string> {
  template ??= fetch(SOURCE)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((json: { tiles: string[] }) => json.tiles[0])
  return template
}

let scratch: CanvasRenderingContext2D | null = null

function rasterize(vt: VectorTile, sx: number, sy: number): Loaded {
  scratch ??= Object.assign(document.createElement('canvas'), { width: RES, height: RES }).getContext('2d', {
    willReadFrequently: true,
  })!
  const ctx = scratch
  ctx.fillStyle = css('land')
  ctx.fillRect(0, 0, RES, RES)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const each = (
    layer: VectorTileLayer | undefined,
    type: 1 | 2 | 3,
    draw: (props: Record<string, unknown>, rings: { x: number; y: number }[][], k: number) => void,
  ) => {
    if (!layer) return
    const k = RES / layer.extent
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      if (f.type === type) draw(f.properties as Record<string, unknown>, f.loadGeometry(), k)
    }
  }
  const path = (rings: { x: number; y: number }[][], k: number, close: boolean) => {
    ctx.beginPath()
    for (const ring of rings) {
      ring.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * k, p.y * k) : ctx.lineTo(p.x * k, p.y * k)))
      if (close) ctx.closePath()
    }
  }
  const fill = (layer: VectorTileLayer | undefined, pick: (props: Record<string, unknown>) => RealBiome | undefined) =>
    each(layer, 3, (props, rings, k) => {
      const biome = pick(props)
      if (!biome) return
      path(rings, k, true)
      ctx.fillStyle = css(biome)
      ctx.fill('evenodd')
    })
  const stroke = (
    layer: VectorTileLayer | undefined,
    width: number,
    pick: (props: Record<string, unknown>) => RealBiome | undefined,
  ) =>
    each(layer, 2, (props, rings, k) => {
      if (props.brunnel === 'tunnel') return
      const biome = pick(props)
      if (!biome) return
      path(rings, k, false)
      ctx.strokeStyle = css(biome)
      ctx.lineWidth = width
      ctx.stroke()
    })

  const L = vt.layers
  // 細い道が通るところは「町」とみなす（家が道ぞいに並ぶ）
  fill(L.landuse, (p) => (TOWN_LANDUSE.has(String(p.class)) ? 'town' : undefined))
  stroke(L.transportation, CELL * 1.3, (p) => (TOWN_ROADS.has(String(p.class)) ? 'town' : undefined))
  fill(L.landcover, (p) => LANDCOVER[String(p.class)])
  fill(L.water, (p) => (p.class === 'swimming_pool' ? undefined : p.class === 'ocean' ? 'deep' : 'water'))
  stroke(L.waterway, CELL * 1.1, (p) => (p.class === 'river' ? 'water' : undefined))
  stroke(L.transportation, CELL * 1.2, (p) => (HIGHWAYS.has(String(p.class)) ? 'road' : undefined))
  stroke(L.transportation, CELL * 1.2, (p) => (p.class === 'rail' ? 'rail' : undefined))

  const pixels = ctx.getImageData(0, 0, RES, RES).data
  const grid = new Uint8Array(SPAN * SPAN)
  for (let j = 0; j < SPAN; j++) {
    for (let i = 0; i < SPAN; i++) {
      const o = ((j * CELL + CELL / 2) * RES + i * CELL + CELL / 2) * 4
      let best = 0
      let bestD = Infinity
      for (let b = 0; b < BIOMES.length; b++) {
        const c = PAINT[BIOMES[b]]
        const d = (pixels[o] - c[0]) ** 2 + (pixels[o + 1] - c[1]) ** 2 + (pixels[o + 2] - c[2]) ** 2
        if (d < bestD) {
          bestD = d
          best = b
        }
      }
      grid[j * SPAN + i] = best
    }
  }

  // 山頂には山を置き、まわりを丘にする
  const soft = new Set([BIOMES.indexOf('land'), BIOMES.indexOf('forest'), BIOMES.indexOf('meadow')])
  each(L.mountain_peak, 1, (props, rings, k) => {
    if (props.class !== 'peak') return
    const i = Math.floor((rings[0][0].x * k) / CELL)
    const j = Math.floor((rings[0][0].y * k) / CELL)
    if (i < 0 || j < 0 || i >= SPAN || j >= SPAN || !soft.has(grid[j * SPAN + i])) return
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const x = i + di
        const y = j + dj
        if (x < 0 || y < 0 || x >= SPAN || y >= SPAN || !soft.has(grid[y * SPAN + x])) continue
        grid[y * SPAN + x] = BIOMES.indexOf('hill')
      }
    }
    grid[j * SPAN + i] = BIOMES.indexOf('mountain')
  })

  const places: Place[] = []
  each(L.place, 1, (props, rings, k) => {
    if (!PLACE_CLASSES.has(String(props.class)) || typeof props.name !== 'string') return
    places.push({
      tx: sx * SPAN + (rings[0][0].x * k) / CELL,
      ty: sy * SPAN + (rings[0][0].y * k) / CELL,
      name: props.name,
    })
  })
  return { grid, places }
}

function pump() {
  while (running < MAX_PARALLEL && queue.length > 0) {
    running++
    // 新しく見えた場所を先に読む
    void queue.pop()!().finally(() => {
      running--
      pump()
    })
  }
}

function request(sx: number, sy: number, key: string) {
  tiles.set(key, 'loading')
  queue.push(async () => {
    try {
      const url = (await tileUrlTemplate())
        .replace('{z}', String(SOURCE_ZOOM))
        .replace('{x}', String(sx))
        .replace('{y}', String(sy))
      const res = await fetch(url)
      if (!res.ok) throw new Error(String(res.status))
      const vt = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())))
      tiles.set(key, rasterize(vt, sx, sy))
    } catch {
      tiles.set(key, 'failed') // つながらなければ、空想の地形で代用する
    }
    for (const fn of listeners) fn(sx, sy)
  })
  pump()
}

function lookup(tx: number, ty: number): Loaded | 'loading' | 'failed' {
  if (ty < 0 || ty >= TILE_COUNT) return 'failed'
  const sx = Math.floor((((tx % TILE_COUNT) + TILE_COUNT) % TILE_COUNT) / SPAN)
  const sy = Math.floor(ty / SPAN)
  const key = `${sx},${sy}`
  const hit = tiles.get(key)
  if (hit) return hit
  request(sx, sy, key)
  return 'loading'
}

/** そのマスの実際の地形。読み込み中は 'loading'、使えないときは null。 */
export function realBiomeAt(tx: number, ty: number): RealBiome | 'loading' | null {
  const tile = lookup(tx, ty)
  if (tile === 'loading') return 'loading'
  if (tile === 'failed') return null
  const i = ((Math.floor(tx) % SPAN) + SPAN) % SPAN
  const j = ((Math.floor(ty) % SPAN) + SPAN) % SPAN
  return BIOMES[tile.grid[j * SPAN + i]]
}

/** いちばん近い実在の地名。まだ分からなければ null。 */
export function nearestRealPlace(tx: number, ty: number): string | null {
  const tile = lookup(tx, ty)
  if (typeof tile === 'string') return null
  let best: string | null = null
  let bestD = Infinity
  for (const p of tile.places) {
    const d = (p.tx - tx) ** 2 + (p.ty - ty) ** 2
    if (d < bestD) {
      bestD = d
      best = p.name
    }
  }
  return best
}
