// Vercel Functions 用の入口。同じ中継を /api/relay で動かす。
// のろしの一覧はインスタンスのメモリにあるので、インスタンスが分かれると互いに見えない。
import { createServer } from 'node:http'
import { attachRelay } from '../server/relay.ts'

const server = createServer((_req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' }).end('WebSocket でつないでください。')
})
attachRelay(server)

export default server
