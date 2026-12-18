// Cloudflare Workers 用の中継。server/relay.ts と同じ決まりで動く。
// Durable Object は世界にひとつだけなので、全員が同じのろしの一覧を見る。
import { DurableObject } from 'cloudflare:workers'
import {
  FIRE_TTL_MS,
  REGION_TILES,
  TILE_COUNT,
  isColor,
  parseSignal,
  type Fire,
  type ServerMsg,
} from '../shared/protocol.ts'

interface Env {
  RELAY: DurableObjectNamespace<Relay>
  ASSETS: Fetcher
}

const RELAY_PATH = '/api/relay'
const MAX_FIRES = 5000
const MAX_PAYLOAD = 2048
const RAISE_INTERVAL_MS = 1500
const REGION_COUNT = Math.ceil(TILE_COUNT / REGION_TILES)

/** 接続ごとの覚え書き。眠っている間も WebSocket に付いて残る。 */
interface Visitor {
  id: string | null
  region: { rx: number; ry: number } | null
  near: number
  lastRaise: number
}

/** 中継につないでよいページ。ブラウザ以外（Origin なし）は通す。 */
const ALLOWED_ORIGINS = new Set(['https://noroshi.toffy.dev', 'https://noroshi.yuiko-dev.workers.dev'])
function originAllowed(request: Request): boolean {
  const origin = request.headers.get('Origin')
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1'
  } catch {
    return false
  }
}

const isIndex = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < max

async function publicId(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12)
}

export class Relay extends DurableObject<Env> {
  private fires = new Map<string, Fire>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // 誰もいなくなるとメモリは消える。燃えている火だけはストレージから戻す。
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.list<Fire>({ prefix: 'fire:' })
      for (const fire of stored.values()) this.fires.set(fire.id, fire)
    })
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket でつないでください。', { status: 426 })
    }
    const pair = new WebSocketPair()
    const visitor: Visitor = { id: null, region: null, near: -1, lastRaise: 0 }
    pair[1].serializeAttachment(visitor)
    this.ctx.acceptWebSocket(pair[1])
    this.broadcastCount()
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX_PAYLOAD) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (typeof msg !== 'object' || msg === null) return
    const visitor = ws.deserializeAttachment() as Visitor

    if (msg.type === 'hello') {
      const key = msg.key
      if (typeof key !== 'string' || key.length < 8 || key.length > 64) return
      // 公開する id は鍵のハッシュ。再読み込みしても自分の火を自分で消せる。
      visitor.id = await publicId(key)
      ws.serializeAttachment(visitor)
      await this.prune()
      this.send(ws, {
        type: 'welcome',
        id: visitor.id,
        now: Date.now(),
        fires: [...this.fires.values()],
        count: this.headcount(),
      })
      // 火を残して出ていた人が戻ると、二重に数えていた分が減る
      this.broadcastCount()
      this.tellNear()
      return
    }
    const id = visitor.id
    if (!id) return

    if (msg.type === 'here') {
      if (!isIndex(msg.rx, REGION_COUNT) || !isIndex(msg.ry, REGION_COUNT)) return
      visitor.region = { rx: msg.rx, ry: msg.ry }
      ws.serializeAttachment(visitor)
      this.tellNear()
      return
    }

    if (msg.type === 'raise') {
      const { tx, ty, color } = msg
      const signal = parseSignal(msg.signal)
      if (!isIndex(tx, TILE_COUNT) || !isIndex(ty, TILE_COUNT) || !isColor(color) || !signal) return
      const now = Date.now()
      if (now - visitor.lastRaise < RAISE_INTERVAL_MS) return
      if (!this.fires.has(id) && this.fires.size >= MAX_FIRES) return
      visitor.lastRaise = now
      ws.serializeAttachment(visitor)
      const fire: Fire = { id, tx, ty, color, signal, startedAt: now, expiresAt: now + FIRE_TTL_MS }
      this.fires.set(id, fire)
      await this.ctx.storage.put(`fire:${id}`, fire)
      await this.scheduleAlarm()
      this.broadcast({ type: 'fire', fire })
    } else if (msg.type === 'douse') {
      if (!this.fires.delete(id)) return
      await this.ctx.storage.delete(`fire:${id}`)
      this.broadcast({ type: 'douse', id })
    }
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.close()
    } catch {
      // すでに閉じている
    }
    this.broadcastCount(ws)
    this.tellNear(ws)
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws)
  }

  /** 燃えつきる時刻に起きて、火を片づける。 */
  async alarm() {
    await this.prune()
    await this.scheduleAlarm()
  }

  private async scheduleAlarm() {
    let next = Infinity
    for (const fire of this.fires.values()) next = Math.min(next, fire.expiresAt)
    if (next === Infinity) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(next + 500)
  }

  private async prune() {
    const now = Date.now()
    let burnt = false
    for (const [id, fire] of this.fires) {
      if (fire.expiresAt > now) continue
      this.fires.delete(id)
      await this.ctx.storage.delete(`fire:${id}`)
      this.broadcast({ type: 'douse', id })
      burnt = true
    }
    if (burnt) {
      this.broadcastCount()
      this.tellNear()
    }
  }

  /**
   * 画面を閉じたあとも燃えている火。火のそばには人がいるものとして、人数に入れる。
   */
  private untended(leaving?: WebSocket): Fire[] {
    const present = new Set<string>()
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === leaving) continue
      const id = (ws.deserializeAttachment() as Visitor | null)?.id
      if (id) present.add(id)
    }
    return [...this.fires.values()].filter((fire) => !present.has(fire.id))
  }

  private headcount(leaving?: WebSocket): number {
    const sockets = this.ctx.getWebSockets().filter((ws) => ws !== leaving)
    return sockets.length + this.untended(leaving).length
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg))
    } catch {
      // 閉じかけの接続には送れない
    }
  }

  private broadcast(msg: ServerMsg, except?: WebSocket) {
    const data = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      try {
        ws.send(data)
      } catch {
        // 閉じかけの接続には送れない
      }
    }
  }

  private broadcastCount(leaving?: WebSocket) {
    this.broadcast({ type: 'count', count: this.headcount(leaving) }, leaving)
  }

  /** 「近くに何人いるか」だけを数える。届くのは約 3km 四方の区画番号で、ほかの人には配らない。 */
  private tellNear(leaving?: WebSocket) {
    const people: { ws: WebSocket; visitor: Visitor }[] = []
    const tally = new Map<string, number>()
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === leaving) continue
      const visitor = ws.deserializeAttachment() as Visitor | null
      if (!visitor?.region) continue
      people.push({ ws, visitor })
      const key = `${visitor.region.rx},${visitor.region.ry}`
      tally.set(key, (tally.get(key) ?? 0) + 1)
    }
    for (const fire of this.untended(leaving)) {
      const key = `${Math.floor(fire.tx / REGION_TILES)},${Math.floor(fire.ty / REGION_TILES)}`
      tally.set(key, (tally.get(key) ?? 0) + 1)
    }
    for (const { ws, visitor } of people) {
      const { rx, ry } = visitor.region!
      let near = -1 // 自分を除く
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) near += tally.get(`${rx + dx},${ry + dy}`) ?? 0
      }
      if (near === visitor.near) continue
      visitor.near = near
      ws.serializeAttachment(visitor)
      this.send(ws, { type: 'near', count: near })
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === RELAY_PATH) {
      if (!originAllowed(request)) return new Response('このページからはつなげません。', { status: 403 })
      return env.RELAY.get(env.RELAY.idFromName('world')).fetch(request)
    }
    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
