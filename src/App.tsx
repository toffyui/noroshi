import { useEffect, useMemo, useRef, useState } from 'react'
import { meaningOf, type Fire, type Signal, type SmokeColor } from '../shared/protocol'
import { ComposeSheet } from './components/ComposeSheet'
import { GuideSheet } from './components/GuideSheet'
import { SignalGlyph } from './components/PatternGlyph'
import { WorldCanvas, type WorldHandle } from './components/WorldCanvas'
import { useRelay } from './useRelay'
import { latLngToTile, placeName, type TilePos } from './world/geo'

type Phase = 'intro' | 'locating' | 'world'

/** 動作確認用: ?lat=35.68&lng=139.76 を付けると、その場所に降り立つ。 */
function overrideFromUrl(): TilePos | null {
  const q = new URLSearchParams(location.search)
  const lat = Number(q.get('lat'))
  const lng = Number(q.get('lng'))
  if (!q.has('lat') || !q.has('lng') || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return latLngToTile(lat, lng)
}

/** はじめの画面の背景にする、実在の場所。開くたびにどれかが出る。 */
const BACKDROPS: [number, number][] = [
  [35.683, 139.757], // 東京・皇居
  [35.452, 139.642], // 横浜港
  [34.687, 135.526], // 大阪城
  [35.011, 135.771], // 京都・鴨川
  [35.171, 136.9], // 名古屋
  [43.062, 141.354], // 札幌
  [41.769, 140.716], // 函館
  [38.369, 141.06], // 松島
  [34.395, 132.455], // 広島
  [33.596, 130.392], // 福岡・博多湾
  [32.745, 129.872], // 長崎
  [26.213, 127.68], // 那覇
]

/** 現在地を使わない人のための、適当な野原。 */
function randomField(): TilePos {
  return latLngToTile(35.681 + (Math.random() - 0.5) * 0.05, 139.767 + (Math.random() - 0.5) * 0.06)
}

const NO_FIRES: Fire[] = []
const noop = () => {}

function useTick(ms: number) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), ms)
    return () => clearInterval(timer)
  }, [ms])
}

const formatRemaining = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function App() {
  const relay = useRelay()
  const worldRef = useRef<WorldHandle>(null)
  const [phase, setPhase] = useState<Phase>('intro')
  const [self, setSelf] = useState<TilePos | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  useTick(500)

  const now = Date.now() + relay.clockOffset
  const fires = useMemo(() => relay.fires.filter((f) => f.expiresAt > now), [relay.fires, now])
  const myFire = fires.find((f) => f.id === relay.myId) ?? null

  // URL で場所が指定されていれば、すぐに降り立つ
  useEffect(() => {
    const pos = overrideFromUrl()
    if (pos) {
      setSelf(pos)
      setPhase('world')
    }
  }, [])

  // 近くの人数を数えてもらうため、いまいる区画（約 3km 四方）を知らせる
  const { here, status } = relay
  useEffect(() => {
    if (self && status === 'open') here(self)
  }, [self, status, here])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  // 歩いたら自分の位置も動く（のろしは、あげた場所に残る）
  const watching = useRef(false)
  const startWatching = () => {
    if (watching.current) return
    watching.current = true
    navigator.geolocation.watchPosition(
      (p) => {
        const next = latLngToTile(p.coords.latitude, p.coords.longitude)
        setSelf((prev) => (prev && prev.tx === next.tx && prev.ty === next.ty ? prev : next))
      },
      () => {},
      { enableHighAccuracy: false, maximumAge: 30_000 },
    )
  }

  const [backdrop] = useState(() => {
    const [lat, lng] = BACKDROPS[Math.floor(Math.random() * BACKDROPS.length)]
    return latLngToTile(lat, lng)
  })

  const landOnField = (message: string | null) => {
    setSelf(randomField())
    setPhase('world')
    setNotice(message)
  }

  const landOnHere = () => {
    if (!('geolocation' in navigator)) {
      landOnField('この端末では現在地が使えないので、適当な野原に降り立ちました。')
      return
    }
    setPhase('locating')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setSelf(latLngToTile(p.coords.latitude, p.coords.longitude))
        setPhase('world')
        startWatching()
      },
      () => landOnField('現在地が分からなかったので、適当な野原に降り立ちました。'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const light = (color: SmokeColor, signal: Signal) => {
    if (!self) return
    if (!relay.raise(self, color, signal)) {
      setNotice('いまは通信が途切れています。つながったら、もう一度あげてください。')
      return
    }
    setComposing(false)
    worldRef.current?.centerOn(self)
  }

  if (phase !== 'world' || !self) {
    return (
      <div className="intro">
        <div className="intro-bg" aria-hidden="true">
          <WorldCanvas key="backdrop" backdrop self={backdrop} fires={NO_FIRES} clockOffset={0} selectedId={null} onSelect={noop} />
        </div>
        <div className="paper intro-card">
          <p className="intro-kicker">れんらくは、けむりで。</p>
          <h1>のろし</h1>
          <p className="intro-lead">
            文字も、声も、スタンプも送れません。
            <br />
            あげられるのは、煙だけ。
          </p>
          <ol className="steps">
            <li>
              <b>燃やすものをえらぶ</b>
              <span>煙の色が変わります。お好みで</span>
            </li>
            <li>
              <b>あげ方をえらぶ</b>
              <span>煙の玉の数に、千年前からの意味があります</span>
            </li>
            <li>
              <b>火をつける</b>
              <span>あとは、誰かが気づくのを待つだけ</span>
            </li>
          </ol>
          <button className="btn primary big" onClick={landOnHere} disabled={phase === 'locating'}>
            {phase === 'locating' ? '現在地をさがしています…' : '現在地に降り立つ'}
          </button>
          <button className="btn ghost" onClick={() => landOnField(null)} disabled={phase === 'locating'}>
            現在地を使わず、適当な野原へ
          </button>
          <p className="fineprint">
            地図は、実際の地形をゆるく写した架空の世界です。現在地は約250m四方のマス目に丸められ、のろしをあげている間だけ、ほかの人に見えます。
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      <WorldCanvas
        key="world"
        myId={relay.myId}
        ref={worldRef}
        self={self}
        fires={fires}
        clockOffset={relay.clockOffset}
        selectedId={null}
        onSelect={noop}
      />

      <div className="hud-top">
        <div className="paper plate">
          <div className="plate-name">{placeName(self)}</div>
          <div className="plate-sub">
            {relay.status === 'open'
              ? `近くに${relay.near ?? 0}人・世界に${relay.count}人`
              : '通信が途切れています…'}
          </div>
        </div>
        <button className="btn" onClick={() => setGuideOpen(true)}>
          のろしの読み方
        </button>
      </div>

      <div className="hud-side">
        <button className="btn square" onClick={() => worldRef.current?.zoomBy(1.4)} aria-label="近づく">
          ＋
        </button>
        <button className="btn square" onClick={() => worldRef.current?.zoomBy(1 / 1.4)} aria-label="遠くを見る">
          －
        </button>
        <button className="btn square" onClick={() => worldRef.current?.centerOn(self)} aria-label="自分の場所へ戻る">
          ◎
        </button>
      </div>

      <div className="hud-bottom">
        {notice && <div className="paper notice">{notice}</div>}

        {myFire ? (
          <div className="paper burning">
            <SignalGlyph signal={myFire.signal} color={myFire.color} />
            <div className="card-body">
              <div className="card-title">
                {meaningOf(myFire) ? `「${meaningOf(myFire)}」` : 'じぶん流の煙'}をあげています
              </div>
              <div className="card-sub">あと {formatRemaining(myFire.expiresAt - now)} で燃えつきます</div>
            </div>
            <button className="btn" onClick={() => relay.douse()}>
              火を消す
            </button>
          </div>
        ) : (
          <button className="btn primary big" onClick={() => setComposing(true)}>
            のろしをあげる
          </button>
        )}
      </div>

      {composing && <ComposeSheet onLight={light} onClose={() => setComposing(false)} />}
      {guideOpen && <GuideSheet onClose={() => setGuideOpen(false)} />}

      <div className="credit">
        地図データ ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>{' '}
        ・{' '}
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{' '}
        ©{' '}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">
          OpenMapTiles
        </a>
      </div>
    </div>
  )
}
