import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` 会启用自签名 HTTPS，方便在手机上通过局域网 IP 测试摄像头
// （浏览器只允许在 HTTPS 或 localhost 下访问摄像头）。
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'https' ? [basicSsl()] : [],
  server: { port: 5173 },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
}));
