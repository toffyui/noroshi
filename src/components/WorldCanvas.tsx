import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { TILE_COUNT, type Fire } from '../../shared/protocol'
import { describeOffset, type TilePos } from '../world/geo'
import { SMOKE_PALETTE, drawCampfire, drawSmoke, smokeHeight } from '../world/smoke'
import { CHUNK, biomeAt, getChunk, hash2, hashString } from '../world/terrain'

export interface WorldHandle {
  centerOn(pos: TilePos): void
  zoomBy(factor: number): void
}

interface Props {
  self: TilePos
  /** 自分の公開 id。自分ののろしの横には、のろし番を描かない。 */
  myId?: string | null
  /** はじめの画面の背景として使うとき。人は描かず、さわれない。 */
  backdrop?: boolean
  fires: Fire[]
  clockOffset: number
  selectedId: string | null
  onSelect(id: string | null): void
}

interface Indicator {
  id: string
  x: number
  y: number
  angle: number
  label: string
  color: Fire['color']
}

const MIN_ZOOM = 10
const MAX_ZOOM = 144
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))

/** 同じマスののろしが重ならないよう、id ごとにマス内で少しずらす。 */
function firePoint(fire: Fire) {
  const seed = hashString(fire.id)
  const angle = hash2(seed, 1, 9) * Math.PI * 2
  return { x: fire.tx + 0.5 + Math.cos(angle) * 0.3, y: fire.ty + 0.5 + Math.sin(angle) * 0.3 }
}

/** 夜は暗くなる（端末の時刻）。 */
function darkness(date: Date): number {
  const h = date.getHours() + date.getMinutes() / 60
  if (h >= 6 && h <= 17) return 0
  if (h > 17 && h < 19.5) return ((h - 17) / 2.5) * 0.42
  if (h > 4.5 && h < 6) return ((6 - h) / 1.5) * 0.42
  return 0.42
}

const onWater = (tx: number, ty: number) => {
  const b = biomeAt(tx, ty)
  return b === 'deep' || b === 'water'
}

/** 水の上では、いかだに乗る。 */
function drawRaft(ctx: CanvasRenderingContext2D, x: number, y: number, u: number) {
  const rect = (dx: number, dy: number, w: number, h: number) =>
    ctx.fillRect(Math.round(x + dx * u), Math.round(y + dy * u), Math.ceil(w * u), Math.ceil(h * u))
  ctx.fillStyle = 'rgba(30, 60, 100, 0.35)'
  rect(-7.5, -2.5, 16, 7)
  ctx.fillStyle = '#6b4a2b'
  rect(-8, -4, 16, 7)
  ctx.fillStyle = '#a47a4a'
  for (let i = 0; i < 3; i++) rect(-8, -4 + i * 2.33, 16, 1.8)
  ctx.fillStyle = '#6b4a2b'
  rect(-5, -4, 1, 7)
  rect(4, -4, 1, 7)
}

/** ほかの人の着物の色。自分の朱とは重ならない色から、id で決まる（誰が見ても同じ色）。 */
const CLOTHES = ['#2f5d8a', '#5f8a3a', '#d9a441', '#7a4f8f', '#3a8f8a', '#8a5a3a', '#d98aa5', '#4a4f6a']
const clothesOf = (id: string) => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return CLOTHES[(h >>> 0) % CLOTHES.length]
}

function drawPerson(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number, clothes = '#c8452c') {
  const u = unit * 1.25
  const rect = (dx: number, dy: number, w: number, h: number) =>
    ctx.fillRect(Math.round(x + dx * u), Math.round(y + dy * u), Math.ceil(w * u), Math.ceil(h * u))
  ctx.fillStyle = 'rgba(0,0,0,0.25)'
  rect(-3, -0.5, 6, 1.5)
  ctx.fillStyle = '#2b2622'
  rect(-2, -10, 4, 2)
  rect(-2, -1, 1.6, 1)
  rect(0.4, -1, 1.6, 1)
  ctx.fillStyle = '#f2c9a0'
  rect(-2, -8, 4, 3)
  ctx.fillStyle = '#2b2622' // 目
  rect(-1.3, -7, 0.8, 0.9)
  rect(0.5, -7, 0.8, 0.9)
  ctx.fillStyle = clothes
  rect(-3, -5, 6, 4)
  ctx.fillStyle = '#f6efdd'
  rect(-0.5, -5, 1, 4)
}

export const WorldCanvas = forwardRef<WorldHandle, Props>(function WorldCanvas(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cam = useRef({ x: props.self.tx + 0.5, y: props.self.ty + 0.5, z: 51 })
  const latest = useRef(props)
  latest.current = props
  const [indicators, setIndicators] = useState<Indicator[]>([])

  useImperativeHandle(ref, () => ({
    centerOn(pos) {
      cam.current.x = pos.tx + 0.5
      cam.current.y = pos.ty + 0.5
    },
    zoomBy(factor) {
      cam.current.z = clampZoom(cam.current.z * factor)
    },
  }))

  // 描画ループ
  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    let raf = 0
    let lastIndicatorAt = 0
    let lastIndicatorJson = '[]'

    const frame = () => {
      raf = requestAnimationFrame(frame)
      const { self, fires, clockOffset, selectedId, backdrop, myId } = latest.current
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const W = canvas.clientWidth
      const H = canvas.clientHeight
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.imageSmoothingEnabled = false

      const c = cam.current
      c.y = Math.max(0, Math.min(TILE_COUNT, c.y))
      const { x: cx, y: cy, z } = c
      const toScreenX = (wx: number) => (wx - cx) * z + W / 2
      const toScreenY = (wy: number) => (wy - cy) * z + H / 2
      const now = Date.now() + clockOffset

      // 地形
      ctx.fillStyle = '#86ba5d'
      ctx.fillRect(0, 0, W, H)
      const chunkPx = CHUNK * z
      const cx0 = Math.floor((cx - W / 2 / z) / CHUNK)
      const cx1 = Math.floor((cx + W / 2 / z) / CHUNK)
      const cy0 = Math.floor((cy - H / 2 / z) / CHUNK)
      const cy1 = Math.floor((cy + H / 2 / z) / CHUNK)
      let budget = 10 // 1 フレームで新しく描くチャンク数の上限
      for (let j = cy0; j <= cy1; j++) {
        for (let i = cx0; i <= cx1; i++) {
          let img = getChunk(i, j, false)
          if (!img && budget > 0) {
            img = getChunk(i, j, true)
            budget--
          }
          if (!img) continue
          const sx = Math.round(toScreenX(i * CHUNK))
          const sy = Math.round(toScreenY(j * CHUNK))
          const ex = Math.round(toScreenX(i * CHUNK) + chunkPx)
          const ey = Math.round(toScreenY(j * CHUNK) + chunkPx)
          ctx.drawImage(img, sx, sy, ex - sx, ey - sy)
        }
      }

      const unit = Math.max(1.5, z / 12) // たき火と人の 1 ドット
      const smokeScale = Math.max(0.6, Math.min(1.4, z / 24))

      // 自分
      const selfX = toScreenX(self.tx + 0.5)
      const selfY = toScreenY(self.ty + 0.5) + unit * 2
      if (!backdrop) {
        if (onWater(self.tx, self.ty)) drawRaft(ctx, selfX, selfY, unit)
        drawPerson(ctx, selfX, selfY, unit)
      }

      // のろし
      const alive = fires.filter((f) => f.expiresAt > now).sort((a, b) => a.ty - b.ty)
      const points = alive.map((fire) => {
        const p = firePoint(fire)
        return { fire, sx: toScreenX(p.x), sy: toScreenY(p.y) }
      })
      const reach = smokeHeight(smokeScale) + 80
      for (const { fire, sx, sy } of points) {
        if (sx < -120 || sx > W + 120 || sy < -20 || sy > H + reach) continue
        if (onWater(fire.tx, fire.ty)) drawRaft(ctx, sx, sy, unit)
        if (fire.id === selectedId) {
          ctx.strokeStyle = '#c8452c'
          ctx.lineWidth = 2
          ctx.setLineDash([5, 4])
          ctx.beginPath()
          ctx.ellipse(sx, sy, 9 * unit, 4.5 * unit, 0, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
        }
        // あげた人は、火のとなりで番をしている
        if (fire.id !== myId) drawPerson(ctx, sx - unit * 8, sy + unit, unit, clothesOf(fire.id))
        drawCampfire(ctx, sx, sy, unit, now, hashString(fire.id))
      }
      for (const { fire, sx, sy } of points) {
        if (sx < -120 || sx > W + 120 || sy < -20 || sy > H + reach) continue
        drawSmoke(ctx, fire, sx, sy - unit * 4, now, smokeScale)
      }

      // 夜
      const dark = darkness(new Date())
      if (dark > 0) {
        ctx.fillStyle = `rgba(16, 22, 58, ${dark})`
        ctx.fillRect(0, 0, W, H)
        ctx.globalCompositeOperation = 'lighter'
        for (const { sx, sy } of points) {
          if (sx < -80 || sx > W + 80 || sy < -80 || sy > H + 80) continue
          const radius = 26 * unit
          const glow = ctx.createRadialGradient(sx, sy - unit * 3, 0, sx, sy - unit * 3, radius)
          glow.addColorStop(0, `rgba(255, 170, 70, ${dark * 0.9})`)
          glow.addColorStop(1, 'rgba(255, 170, 70, 0)')
          ctx.fillStyle = glow
          ctx.fillRect(sx - radius, sy - unit * 3 - radius, radius * 2, radius * 2)
        }
        ctx.globalCompositeOperation = 'source-over'
      }

      // 画面の外ののろしは、ふちに方角の目印を出す（近い順に 6 本まで）
      const wall = performance.now()
      if (wall - lastIndicatorAt > 150) {
        lastIndicatorAt = wall
        const box = { l: 84, r: W - 140, t: 96, b: H - 150 }
        const next: Indicator[] = points
          .filter(({ sx, sy }) => sx < 0 || sx > W || sy < 40 || sy > H + 60)
          .map((p) => ({ ...p, d: Math.hypot(p.fire.tx - self.tx, p.fire.ty - self.ty) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 6)
          .map(({ fire, sx, sy }) => {
            const dx = sx - W / 2
            const dy = sy - H / 2
            const tx = dx === 0 ? Infinity : (dx > 0 ? box.r - W / 2 : W / 2 - box.l) / Math.abs(dx)
            const ty = dy === 0 ? Infinity : (dy > 0 ? box.b - H / 2 : H / 2 - box.t) / Math.abs(dy)
            const t = Math.min(tx, ty)
            return {
              id: fire.id,
              x: Math.round(W / 2 + dx * t),
              y: Math.round(H / 2 + dy * t),
              angle: Math.round((Math.atan2(dy, dx) * 180) / Math.PI),
              label: describeOffset(self, fire),
              color: fire.color,
            }
          })
        const json = JSON.stringify(next)
        if (json !== lastIndicatorJson) {
          lastIndicatorJson = json
          setIndicators(next)
        }
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // 操作: ドラッグで移動、ホイール・ピンチで拡大縮小、タップでのろしを選ぶ
  useEffect(() => {
    const canvas = canvasRef.current!
    const pointers = new Map<number, { x: number; y: number }>()
    let moved = 0
    let pinchDist = 0

    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 1) moved = 0
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y)
        moved = 999
      }
    }
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const c = cam.current
      if (pointers.size === 1) {
        const dx = e.clientX - prev.x
        const dy = e.clientY - prev.y
        moved += Math.abs(dx) + Math.abs(dy)
        c.x -= dx / c.z
        c.y -= dy / c.z
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinchDist > 0) c.z = clampZoom((c.z * dist) / pinchDist)
        pinchDist = dist
      }
    }
    const up = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && moved < 8 && e.type === 'pointerup'
      pointers.delete(e.pointerId)
      if (!wasTap) return

      const rect = canvas.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const { fires, clockOffset, onSelect } = latest.current
      const c = cam.current
      const now = Date.now() + clockOffset
      const tall = smokeHeight(Math.max(0.6, Math.min(1.4, c.z / 24)))
      let best: string | null = null
      let bestDx = 44
      for (const fire of fires) {
        if (fire.expiresAt <= now) continue
        const p = firePoint(fire)
        const sx = (p.x - c.x) * c.z + rect.width / 2
        const sy = (p.y - c.y) * c.z + rect.height / 2
        const dx = Math.abs(px - sx)
        if (dx < bestDx && py < sy + 22 && py > sy - tall - 10) {
          best = fire.id
          bestDx = dx
        }
      }
      onSelect(best)
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = cam.current
      const rect = canvas.getBoundingClientRect()
      const px = e.clientX - rect.left - rect.width / 2
      const py = e.clientY - rect.top - rect.height / 2
      const z = clampZoom(c.z * Math.exp(-e.deltaY * 0.0015))
      // カーソルの下の場所が動かないように
      c.x += px / c.z - px / z
      c.y += py / c.z - py / z
      c.z = z
    }

    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('wheel', wheel)
    }
  }, [])

  return (
    <>
      <canvas ref={canvasRef} className="world" aria-label="架空の世界の地図" />
      {indicators.map((ind) => (
        <button
          key={ind.id}
          className="indicator"
          style={{ left: ind.x, top: ind.y }}
          onClick={() => {
            const fire = latest.current.fires.find((f) => f.id === ind.id)
            if (!fire) return
            cam.current.x = fire.tx + 0.5
            cam.current.y = fire.ty + 0.5
            latest.current.onSelect(fire.id)
          }}
        >
          <span className="indicator-arrow" style={{ transform: `rotate(${ind.angle}deg)` }}>
            ➤
          </span>
          <span className="indicator-dot" style={{ background: SMOKE_PALETTE[ind.color].light }} />
          {ind.label}
        </button>
      ))}
    </>
  )
})
