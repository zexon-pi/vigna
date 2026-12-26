import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const port = Number(loadEnv(mode, process.cwd(), 'DEV_API_PORT').DEV_API_PORT) || 3001;
  const target = 'http://127.0.0.1:' + port;
  return {
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          xyflow: ['@xyflow/react'],
          icons: ['lucide-react'],
        },
      },
    },
  },
  server: {
    port: 4173,
    strictPort: false,
    proxy: {
      '/api': target,
      '/webhook': target,
    },
  },
  };
});
