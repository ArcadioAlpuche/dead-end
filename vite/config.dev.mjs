import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { aiNpcDevPlugin, DEFAULT_AI_MODEL } from './aiNpcDevServer.mjs'

// https://vitejs.dev/config/
export function aiNpcServerEnv(mode, root) {
    // Empty prefix reads server-only variables too. Vite still exposes only
    // VITE_-prefixed variables to client code.
    const env = loadEnv(mode, root, '')
    return { apiKey: env.OPENAI_API_KEY ?? '', model: env.OPENAI_MODEL || DEFAULT_AI_MODEL,
        npcLabLiveEnabled: env.NPC_LAB_LIVE_ENABLED === '1',
        npcLabMaxRequests: Number(env.NPC_LAB_MAX_REQUESTS) || 10 }
}

export default defineConfig(({ mode }) => ({
    base: './',
    plugins: [
        react(),
        aiNpcDevPlugin(aiNpcServerEnv(mode, process.cwd())),
    ],
    server: {
        host: '127.0.0.1', port: 8080, strictPort: true
    }
}))
