import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    proxy: Object.fromEntries(['/api', '/docs', '/openapi.yaml', '/metrics'].map(path => [path, 'http://127.0.0.1:' + (process.env.PORT || 3010)])),
  },
});
