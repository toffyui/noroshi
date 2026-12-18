import type { Server as HttpServer } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { attachRelay } from './server/relay.ts'

// 開発サーバーに狼煙の中継(WebSocket)を同居させる。`npm run dev` だけで動く。
function noroshiRelay(): Plugin {
  return {
    name: 'noroshi-relay',
    configureServer(server) {
      if (server.httpServer) attachRelay(server.httpServer as HttpServer)
    },
    configurePreviewServer(server) {
      attachRelay(server.httpServer as HttpServer)
    },
  }
}

export default defineConfig({
  plugins: [react(), noroshiRelay()],
})
