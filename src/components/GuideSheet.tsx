import { useState } from 'react'
import { KANA_ROWS, MEANINGS, PATTERN_INFO, SMOKE_PATTERNS } from '../../shared/protocol'
import { PatternGlyph } from './PatternGlyph'

type Tab = 'preset' | 'kana' | 'history'

const TABS: { id: Tab; label: string }[] = [
  { id: 'preset', label: 'きまり文句' },
  { id: 'kana', label: 'ことば' },
  { id: 'history', label: 'のろしの歴史' },
]

// 調べた範囲の話。出典は Wikipedia「のろし」「Smoke signal」「Phryctoria」ほか。
const HISTORY: { title: string; body: string }[] = [
  {
    title: '1つは客、2つは敵、3つは大軍',
    body: '平安時代の法令集『延喜式』は、九州・大宰府であげるのろしをこう決めていました。使いの船と分かれば1つ、賊と分かれば2つ、200艘以上なら3つ。「きまり文句」はこれをそのまま使っています。',
  },
  {
    title: '色は、燃やすもので変わる',
    body: '古代日本の烽（とぶひ）は、ヨモギやワラを燃やしました。江戸時代の忍術書『萬川集海』などは、のろしの材料に狼の糞、杉、ヒノキ、ヨモギ、松、硝石、硫黄を挙げています。ただ、どれが何色で、色にどんな意味があったかは伝わっていません。このアプリの白・黒・黄は、材料の性質から当てはめたものです。',
  },
  {
    title: '本数は、敵の多さ',
    body: '兵法書『訓閲集』では、敵が少なければ1本、中くらいなら2本、多ければ3本。朝鮮の烽燧は、平時の1本から敵が上陸した5本までの5段階でした。',
  },
  {
    title: '昼は煙、夜は火',
    body: '奈良時代の法律（軍防令）は、昼は煙、夜は火をあげると決めていました。次の台が応えなければ、走って伝えます。このアプリでも、夜になると火が光ります。',
  },
  {
    title: '共通の暗号は、なかった',
    body: '北米の先住民があげたのろしに決まった暗号はなく、部族ごと、あるいは当事者どうしで意味を取り決めていました。敵にも見えてしまうからです。「じぶん流」はこれにあたります。',
  },
  {
    title: 'あげる場所にも意味がある',
    body: '丘の中腹からあがれば「無事」、頂上からなら「危険」を意味した、という言い伝えがあります。',
  },
  {
    title: '文字も送れた',
    body: '古代ギリシャのポリュビオスは、松明5本を2組ならべ、左の本数で表の行、右の本数で列を示して文字を送りました。「ことば」はこの方式を五十音にあてはめたものです。',
  },
  {
    title: '黒と白',
    body: 'バチカンの教皇選挙では、1914年から、黒い煙は「まだ決まらない」、白い煙は「新しい教皇が決まった」の合図です。',
  },
  {
    title: 'いまの日本では',
    body: '屋外でのろしをあげるには、あらかじめ消防署への届け出が必要です。ここでなら、いくらあげても怒られません。',
  },
]

export function GuideSheet({ onClose }: { onClose(): void }) {
  const [tab, setTab] = useState<Tab>('preset')
  return (
    <div className="scrim" onClick={onClose}>
      <div className="paper sheet" onClick={(e) => e.stopPropagation()}>
        <h2>のろしの読み方</h2>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={t.id === tab}
              className={`tab ${t.id === tab ? 'on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'preset' && (
          <>
            <p className="how">
              意味は<b>玉の数</b>だけで決まります。平安時代の『延喜式』にある、九州・大宰府で使われた決まりそのままです。
              色は燃やすものの違いで、意味は変わりません。答えはどこにも出ないので、煙を見て読みとってください。
            </p>
            <table className="guide">
              <tbody>
                {SMOKE_PATTERNS.map((p) => (
                  <tr key={p}>
                    <th>
                      <PatternGlyph pattern={p} color="white" />
                      {PATTERN_INFO[p].name}
                    </th>
                    <td>
                      <b>{MEANINGS[p].short}</b>
                      <small>{MEANINGS[p].detail}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {tab === 'kana' && (
          <>
            <p className="how">
              かな1文字を、<b>大きい玉</b>の数（行）と<b>小さい玉</b>の数（段）で送ります。たとえば「の」は、大きい玉5つのあとに小さい玉5つ。文字のあいだは少し休みます。
            </p>
            <table className="guide kana">
              <thead>
                <tr>
                  <th>大＼小</th>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <th key={n}>{n}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {KANA_ROWS.map((row, r) => (
                  <tr key={r}>
                    <th>{r + 1}</th>
                    {[...row].map((ch, c) => (
                      <td key={c}>{ch === '　' ? '' : ch}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="how">濁点（゛）や小さい「っ」は煙にのりません。「ごはん」は「こはん」になります。</p>
          </>
        )}

        {tab === 'history' && (
          <dl className="history">
            {HISTORY.map((h) => (
              <div key={h.title}>
                <dt>{h.title}</dt>
                <dd>{h.body}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="sheet-actions">
          <button className="btn primary" onClick={onClose}>
            わかった
          </button>
        </div>
      </div>
    </div>
  )
}
