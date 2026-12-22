import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // shadcn registry components import via the @/ alias (see components.json)
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  base: process.env.GITHUB_PAGES === 'true' ? '/beauty/' : '/',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-scanner',
              test: /@zxing/,
              priority: 30,
            },
            {
              name: 'vendor-three',
              test: /node_modules[\\/]three[\\/]/,
              priority: 28,
            },
            {
              name: 'vendor-motion',
              test: /framer-motion/,
              priority: 25,
            },
            {
              name: 'vendor-data',
              test: /node_modules[\\/](dexie|zod|fuse\.js)/,
              priority: 20,
            },
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)/,
              priority: 15,
            },
            {
              name: 'vendor-icons',
              test: /lucide-react/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
