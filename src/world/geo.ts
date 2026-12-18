import { REGION_TILES, TILE_COUNT } from '../../shared/protocol'
import { nearestRealPlace } from './realmap'
import { biomeAt, hash2, hashString } from './terrain'

export interface TilePos {
  tx: number
  ty: number
}

/** 緯度経度 → 世界のマス目（整数）。ここで約 100m 単位に丸まる。 */
export function latLngToTile(lat: number, lng: number): TilePos {
  const clamped = Math.max(-85, Math.min(85, lat))
  const rad = (clamped * Math.PI) / 180
  const x = ((lng + 180) / 360) * TILE_COUNT
  const y = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * TILE_COUNT
  const wrap = (v: number) => ((Math.floor(v) % TILE_COUNT) + TILE_COUNT) % TILE_COUNT
  return { tx: wrap(x), ty: Math.max(0, Math.min(TILE_COUNT - 1, Math.floor(y))) }
}

function metersPerTile(ty: number): number {
  const n = Math.PI * (1 - (2 * ty) / TILE_COUNT)
  const lat = Math.atan(Math.sinh(n))
  return (40075016.686 * Math.cos(lat)) / TILE_COUNT
}

export function distanceMeters(a: TilePos, b: TilePos): number {
  return Math.hypot(a.tx - b.tx, a.ty - b.ty) * metersPerTile((a.ty + b.ty) / 2)
}

const DIRECTIONS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西']

export function bearing(from: TilePos, to: TilePos): string {
  const deg = (Math.atan2(to.tx - from.tx, -(to.ty - from.ty)) * 180) / Math.PI
  return DIRECTIONS[((Math.round(deg / 45) % 8) + 8) % 8]
}

export function formatDistance(m: number): string {
  if (m < 100) return 'すぐそば'
  if (m < 1000) return `約${Math.round(m / 100) * 100}m`
  if (m < 100_000) return `約${(m / 1000).toFixed(1)}km`
  return `約${Math.round(m / 1000).toLocaleString('ja-JP')}km`
}

/** 「北東に 約2.3km」のような言い方。同じマスなら「すぐそば」。 */
export function describeOffset(from: TilePos, to: TilePos): string {
  const m = distanceMeters(from, to)
  return m < 100 ? 'すぐそば' : `${bearing(from, to)}に ${formatDistance(m)}`
}

const NAME_HEADS = [
  'けむり', 'かすみ', 'ほむら', 'たきび', 'もくもく', 'すす', 'ひのき', 'こだま', 'ゆうやけ', 'つきみ',
  'かぜ', 'どんぐり', 'きつね', 'たぬき', 'おぼろ', 'ぽかぽか', 'やまびこ', 'あかね', 'しらかば', 'ほしくず',
]
const NAME_TAILS = {
  water: ['浜', '湖畔', 'ヶ浦', '岬'],
  forest: ['の森', 'の杜', '林'],
  high: ['峠', '岳', '山'],
  plain: ['村', 'ヶ原', 'の里', 'ヶ丘', '台', '谷'],
}

const REGION = REGION_TILES // 約 3km 四方ごとにひとつの地名

/** 「近く」を数えるための区画番号。 */
export const regionOf = (pos: TilePos) => ({ rx: Math.floor(pos.tx / REGION), ry: Math.floor(pos.ty / REGION) })

const REAL_TAILS = ['村', 'の里', 'ヶ原', '谷']

/**
 * その土地の名前。実在の地名が分かれば、それをもじる（「渋谷区」→「渋谷の里」）。
 * 分からなければ、まるごと架空の名前にする。
 */
export function placeName(pos: TilePos): string {
  const real = nearestRealPlace(pos.tx, pos.ty)
  if (real) {
    const stem = real.length > 2 ? real.replace(/[都道府県市区町村]$/, '') : real
    return stem + REAL_TAILS[Math.floor(hash2(hashString(stem), 0, 503) * REAL_TAILS.length)]
  }
  const rx = Math.floor(pos.tx / REGION)
  const ry = Math.floor(pos.ty / REGION)
  const biome = biomeAt(rx * REGION + REGION / 2, ry * REGION + REGION / 2)
  const tails =
    biome === 'deep' || biome === 'water' || biome === 'sand'
      ? NAME_TAILS.water
      : biome === 'forest'
        ? NAME_TAILS.forest
        : biome === 'hill' || biome === 'mountain'
          ? NAME_TAILS.high
          : NAME_TAILS.plain
  const head = NAME_HEADS[Math.floor(hash2(rx, ry, 501) * NAME_HEADS.length)]
  const tail = tails[Math.floor(hash2(rx, ry, 502) * tails.length)]
  return head + tail
}
