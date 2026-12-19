import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API rejects foreign hosts and origins. The proxy keeps the browser's Host header
// (no changeOrigin), so API requests stay same-origin with the dashboard.
// Mode "e2e" targets the disposable Playwright API instead of the development server, so both
// pairs of servers can run side by side.
function ports(mode: string) {
  if (mode === 'e2e') return { web: 5174, api: 4311 }
  return { web: 5173, api: 4310 }
}

export default defineConfig(({ mode }) => {
  const { web, api } = ports(mode)
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: web,
      strictPort: true,
      cors: false,
      // The workspace also contains private artwork and database snapshots.
      fs: { allow: ['.', '../shared', '../../node_modules'] },
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${api}`,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    preview: { host: '127.0.0.1', cors: false },
  }
})
