import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientMsg, Fire, ServerMsg, Signal, SmokeColor } from '../shared/protocol'
import { regionOf, type TilePos } from './world/geo'

export type RelayStatus = 'connecting' | 'open' | 'closed'

const KEY_STORAGE = 'noroshi-key'

/** この端末だけが知っている鍵。再読み込みしても自分ののろしを自分のものとして扱える。 */
function getKey(): string {
  try {
    const saved = localStorage.getItem(KEY_STORAGE)
    if (saved) return saved
  } catch {
    // localStorage が使えなくても動かす
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  try {
    localStorage.setItem(KEY_STORAGE, key)
  } catch {
    // 保存できなければこのタブ限りの鍵になる
  }
  return key
}

export function useRelay() {
  const [status, setStatus] = useState<RelayStatus>('connecting')
  const [myId, setMyId] = useState<string | null>(null)
  const [fires, setFires] = useState<Fire[]>([])
  const [count, setCount] = useState(0)
  const [clockOffset, setClockOffset] = useState(0) // サーバー時刻 − 端末時刻
  const [near, setNear] = useState<number | null>(null) // 近くにいる、自分以外の人数
  const wsRef = useRef<WebSocket | null>(null)
  const regionRef = useRef<{ rx: number; ry: number } | null>(null)

  useEffect(() => {
    let disposed = false
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      // 画面と中継を別の場所に置くときは、ビルド時に VITE_RELAY_URL で中継の場所を教える
      const ws = new WebSocket(import.meta.env.VITE_RELAY_URL || `${scheme}://${location.host}/api/relay`)
      wsRef.current = ws
      setStatus('connecting')

      ws.onopen = () => {
        attempt = 0
        ws.send(JSON.stringify({ type: 'hello', key: getKey() } satisfies ClientMsg))
      }
      ws.onmessage = (event) => {
        let msg: ServerMsg
        try {
          msg = JSON.parse(event.data)
        } catch {
          return
        }
        switch (msg.type) {
          case 'welcome':
            setStatus('open')
            setMyId(msg.id)
            setFires(msg.fires)
            setCount(msg.count)
            setClockOffset(msg.now - Date.now())
            if (regionRef.current) ws.send(JSON.stringify({ type: 'here', ...regionRef.current } satisfies ClientMsg))
            break
          case 'near':
            setNear(msg.count)
            break
          case 'fire': {
            const fire = msg.fire
            setFires((prev) => [...prev.filter((f) => f.id !== fire.id), fire])
            break
          }
          case 'douse': {
            const id = msg.id
            setFires((prev) => prev.filter((f) => f.id !== id))
            break
          }
          case 'count':
            setCount(msg.count)
            break
        }
      }
      ws.onclose = () => {
        if (disposed || wsRef.current !== ws) return
        setStatus('closed')
        timer = setTimeout(connect, Math.min(8000, 1000 * 2 ** attempt++))
      }
    }

    connect()
    return () => {
      disposed = true
      clearTimeout(timer)
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [])

  const send = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify(msg))
    return true
  }, [])

  const raise = useCallback(
    (pos: TilePos, color: SmokeColor, signal: Signal) =>
      send({ type: 'raise', tx: pos.tx, ty: pos.ty, color, signal }),
    [send],
  )
  /** いまいる区画（約 3km 四方）だけを知らせる。近くの人数を数えるため。 */
  const here = useCallback(
    (pos: TilePos) => {
      const region = regionOf(pos)
      const prev = regionRef.current
      if (prev && prev.rx === region.rx && prev.ry === region.ry) return
      regionRef.current = region
      send({ type: 'here', ...region })
    },
    [send],
  )
  const douse = useCallback(() => send({ type: 'douse' }), [send])

  return { status, myId, fires, count, near, clockOffset, raise, douse, here }
}
