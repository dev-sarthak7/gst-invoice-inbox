import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// API_URL points the dev server at an API on another port or machine.
const apiUrl = process.env.API_URL || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': apiUrl } },
});
