import { createHash } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import {
  FIRE_TTL_MS,
  REGION_TILES,
  TILE_COUNT,
  isColor,
  parseSignal,
  type Fire,
  type ServerMsg,
} from '../shared/protocol.ts'

export const RELAY_PATH = '/api/relay'

const MAX_FIRES = 5000
const RAISE_INTERVAL_MS = 1500

/**
 * のろしの中継。いま上がっているのろしをメモリに持ち、全員に配るだけ。
 * 保存はしない。火は 5 分で燃えつき、サーバーを止めれば全部消える。
 */
export function attachRelay(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 })
  const fires = new Map<string, Fire>()

  server.on('upgrade', (req, socket, head) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== RELAY_PATH) return // Vite の HMR など他の WebSocket には触らない
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })

  const send = (ws: WebSocket, msg: ServerMsg) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }
  const broadcast = (msg: ServerMsg) => {
    const data = JSON.stringify(msg)
    for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.send(data)
  }
  // 画面を閉じたあとも燃えている火。火のそばには人がいるものとして、人数に入れる。
  const untended = () => {
    const present = new Set<string>()
    for (const v of visitors.values()) if (v.id) present.add(v.id)
    return [...fires.values()].filter((fire) => !present.has(fire.id))
  }
  const headcount = () => wss.clients.size + untended().length
  const broadcastCount = () => broadcast({ type: 'count', count: headcount() })

  const prune = () => {
    const now = Date.now()
    let burnt = false
    for (const [id, fire] of fires) {
      if (fire.expiresAt <= now) {
        fires.delete(id)
        broadcast({ type: 'douse', id })
        burnt = true
      }
    }
    if (burnt) broadcastCount()
  }
  setInterval(prune, 5000).unref()

  // 「近くに何人いるか」だけを数える。届くのは約 3km 四方の区画番号で、ほかの人には配らない。
  interface Visitor {
    id: string | null
    region: { rx: number; ry: number } | null
    near: number
  }
  const visitors = new Map<WebSocket, Visitor>()
  const regionCount = Math.ceil(TILE_COUNT / REGION_TILES)
  const tellNear = () => {
    const tally = new Map<string, number>()
    for (const v of visitors.values()) {
      if (!v.region) continue
      const key = `${v.region.rx},${v.region.ry}`
      tally.set(key, (tally.get(key) ?? 0) + 1)
    }
    for (const fire of untended()) {
      const key = `${Math.floor(fire.tx / REGION_TILES)},${Math.floor(fire.ty / REGION_TILES)}`
      tally.set(key, (tally.get(key) ?? 0) + 1)
    }
    for (const [ws, v] of visitors) {
      if (!v.region) continue
      let near = -1 // 自分を除く
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) near += tally.get(`${v.region.rx + dx},${v.region.ry + dy}`) ?? 0
      }
      if (near !== v.near) {
        v.near = near
        send(ws, { type: 'near', count: near })
      }
    }
  }
  setInterval(tellNear, 2000).unref()

  wss.on('connection', (ws) => {
    let id: string | null = null
    let lastRaise = 0
    const visitor: Visitor = { id: null, region: null, near: -1 }
    visitors.set(ws, visitor)

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(String(raw))
      } catch {
        return
      }
      if (typeof msg !== 'object' || msg === null) return

      if (msg.type === 'hello') {
        const key = msg.key
        if (typeof key !== 'string' || key.length < 8 || key.length > 64) return
        // 公開する id は鍵のハッシュ。再読み込みしても自分の火を自分で消せる。
        id = createHash('sha256').update(key).digest('hex').slice(0, 12)
        visitor.id = id
        prune()
        send(ws, { type: 'welcome', id, now: Date.now(), fires: [...fires.values()], count: headcount() })
        broadcastCount() // 火を残して出ていた人が戻ると、二重に数えていた分が減る
        return
      }
      if (!id) return

      const isIndex = (v: unknown, max: number): v is number =>
        typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < max

      if (msg.type === 'here') {
        if (!isIndex(msg.rx, regionCount) || !isIndex(msg.ry, regionCount)) return
        visitor.region = { rx: msg.rx, ry: msg.ry }
        return
      }

      if (msg.type === 'raise') {
        const { tx, ty, color } = msg
        const signal = parseSignal(msg.signal)
        if (!isIndex(tx, TILE_COUNT) || !isIndex(ty, TILE_COUNT) || !isColor(color) || !signal) return
        const now = Date.now()
        if (now - lastRaise < RAISE_INTERVAL_MS) return
        if (!fires.has(id) && fires.size >= MAX_FIRES) return
        lastRaise = now
        const fire: Fire = { id, tx, ty, color, signal, startedAt: now, expiresAt: now + FIRE_TTL_MS }
        fires.set(id, fire)
        broadcast({ type: 'fire', fire })
      } else if (msg.type === 'douse') {
        if (fires.delete(id)) broadcast({ type: 'douse', id })
      }
    })

    ws.on('close', () => {
      visitors.delete(ws)
      broadcastCount()
    })
    ws.on('error', () => ws.terminate())
    broadcastCount()
  })

  return wss
}
