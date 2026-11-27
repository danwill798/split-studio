import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, './src/shared'),
      '@server': path.resolve(__dirname, './src/server'),
      '@ui': path.resolve(__dirname, './src/ui'),
      '@remotion': path.resolve(__dirname, './src/remotion'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'app/dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        stillRenderer: path.resolve(__dirname, 'still-renderer.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('xlsx')) return 'vendor-xlsx';
            if (id.includes('/zod/') || id.includes('\\zod\\')) return 'vendor-zod';
            if (
              id.includes('react') ||
              id.includes('scheduler') ||
              id.includes('zustand') ||
              id.includes('immer')
            ) {
              return 'vendor-react';
            }
            if (id.includes('@tanstack')) return 'vendor-table';
          }
          if (
            id.includes('/src/shared/') ||
            id.includes('\\src\\shared\\') ||
            id.includes('/src/remotion/') ||
            id.includes('\\src\\remotion\\')
          ) {
            return 'shared-engine';
          }
          if (
            id.includes('/src/ui/components/VideoKit/inspector/') ||
            id.includes('\\src\\ui\\components\\VideoKit\\inspector\\')
          ) {
            return 'layer-inspectors';
          }
        },
      },
    },
  },
});
