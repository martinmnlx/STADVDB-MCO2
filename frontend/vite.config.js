import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'API_')
  const proxy = Object.fromEntries([1, 2, 3].map((id) => [
    `^/api/nodes/${id}/(?:health|services)(?:[/?]|$)`,
    {
      target: env[`API_NODE_${id}_ORIGIN`]?.trim() || `http://127.0.0.1:${2999 + id}`,
      rewrite: (path) => path.replace(`/api/nodes/${id}/`, '/api/'),
    },
  ]))
  proxy['/api'] = env.API_PROXY_TARGET?.trim() || 'http://127.0.0.1:3000'
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy,
    },
  }
})
