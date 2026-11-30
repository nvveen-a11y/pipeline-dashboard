import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev runs at "/", the GitHub Pages build sets VITE_BASE=/<repo-name>/.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
          charts: ['recharts'],
        },
      },
    },
  },
});
