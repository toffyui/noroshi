# のろし

れんらくは、けむりで。

文字も、声も、スタンプも送れません。あげられるのは煙だけ、というジョークアプリです。
実際の地図をドット絵にデフォルメした世界に降り立ち、のろしをあげると、ほかの人の画面にもリアルタイムで煙があがります。

## あそびかた

1. 「現在地に降り立つ」か「適当な野原へ」を選ぶ
2. 燃やすもの（煙の色）と、あげ方を選ぶ
3. 火をつける。のろしは5分で燃えつきます

ほかの人ののろしの意味は、どこにも表示されません。煙を見て読みとってください。

### あげ方は3通り

| あげ方 | 内容 |
| --- | --- |
| きまり文句 | 煙の玉の数で意味が決まる。1つ＝客が来た、2つ＝敵が来た、3つ＝大軍が来た |
| ことば | ひらがな10文字まで。1文字ずつ、大きい玉の数（行）と小さい玉の数（段）で送る |
| じぶん流 | ボタンを押している間だけ煙が出る。押した・離した長さがそのままくり返される |

きまり文句は、平安時代の法令集『延喜式』にある大宰府の烽（とぶひ）の決まりをそのまま使っています。

> 明知使船、不問客主、挙烽一炬。若知賊者放両炬。二百艘已上放三炬

## しくみ

- **世界**: Web メルカトル zoom 17 のマス目（日本付近で1マス約250m）。[OpenFreeMap](https://openfreemap.org/) のベクタータイルから海・川・森・町・線路などを拾い、マスごとの地形に置きかえて Canvas に描きます
- **位置**: 現在地はマスに丸めて扱い、のろしをあげている間だけほかの人に見えます。「近くに○人」は約3km四方の区画番号だけで数えます
- **通信**: 小さな WebSocket 中継（`/api/relay`）。本番は Cloudflare の Durable Object ひとつに全員がつながります。データベースはなく、燃えているのろしだけを覚えています
- **煙**: 状態を送りません。あげた時刻と時間割から、全員の画面で同じ形を計算します

## うごかす

Node.js 24 以上が必要です。

```sh
npm install
npm run dev      # 開発サーバー（中継も同じポートで動く）
```

```sh
npm run build
npm start        # dist の配信と中継を1プロセスで（PORT 既定 3000）
```

## デプロイ

中継は Cloudflare Workers（Durable Object）、画面は Vercel に載せています。

- **中継**: `npm run deploy` で Cloudflare に出します（初回は `npx wrangler login`）。Worker は画面も配るので、Cloudflare だけでも動きます
- **画面**: GitHub に push すると Vercel がビルドします。中継の場所は `vercel.json` の `VITE_RELAY_URL` で教えています

通信の決まり（`shared/protocol.ts`）を変えたら、両方を出し直してください。

## つくり

```
worker/           Cloudflare Workers 用の中継（Durable Object）と静的ファイルの配信
server/           開発用・単体起動用の中継（Node.js）
shared/           通信の型、のろしのことば、煙の時間割
src/world/        実地図の読みこみ、地形、煙の描画
src/components/   地図、のろしをあげる画面、読み方
```

## 地図データ

© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors ・ [OpenFreeMap](https://openfreemap.org/) ・ © [OpenMapTiles](https://openmaptiles.org/)
