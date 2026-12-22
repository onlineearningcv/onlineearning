import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'copy-mobile-logo',
      apply: 'build',
      closeBundle(error?: Error) {
        if (error) return;
        const outDir = path.resolve(import.meta.dirname, 'mobile-dist');
        const logoSrc = path.resolve(import.meta.dirname, 'public/logo.png');
        if (fs.existsSync(outDir) && fs.existsSync(logoSrc)) {
          fs.copyFileSync(logoSrc, path.resolve(outDir, 'logo.png'));
        }
      },
    },
  ],
  publicDir: false,
  build: {
    outDir: 'mobile-dist',
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(import.meta.dirname, 'mobile-app.html'),
    },
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@mobile': path.resolve(import.meta.dirname, 'src-mobile'),
    },
  },
});
