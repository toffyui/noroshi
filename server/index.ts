// 本番用: ビルド済みの dist を配りつつ、同じポートでのろしを中継する。
//   npm run build && npm start
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attachRelay } from './relay.ts'

const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const port = Number(process.env.PORT ?? 3000)

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
}

const server = createServer((req, res) => {
  let pathname = '/'
  try {
    pathname = decodeURIComponent((req.url ?? '/').split('?')[0])
  } catch {
    // 壊れた URL はトップへ
  }
  let file = normalize(join(dist, pathname))
  const inside = file === dist || file.startsWith(dist + sep)
  if (!inside || !existsSync(file) || !statSync(file).isFile()) file = join(dist, 'index.html')
  if (!existsSync(file)) {
    res.writeHead(404).end('dist がありません。先に npm run build を実行してください。')
    return
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
})

attachRelay(server)
server.listen(port, () => console.log(`のろし: http://localhost:${port}`))
