import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The API port comes from PORT (shell or .env), defaulting to 3001, so the proxy and server always agree.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = process.env.PORT || env.PORT || 3001;
  return {
    plugins: [react()],
    server: { proxy: { '/api': `http://localhost:${apiPort}` } },
  };
});
