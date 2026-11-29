/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** 本地 AI 代理地址：与 server/ai-review-server.ts 的默认监听一致。 */
const AI_PROXY_TARGET = process.env.CG_AI_PROXY_TARGET ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 浏览器始终只请求同源相对路径 /api/ai-review，密钥留在 Node 代理进程的环境变量里
  server: { proxy: { '/api/ai-review': { target: AI_PROXY_TARGET, changeOrigin: true } } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
