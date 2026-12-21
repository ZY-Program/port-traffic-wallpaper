import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    outDir: 'dist/wallpaper', target: 'es2020',
    modulePreload: false, cssCodeSplit: false,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
  plugins: [{
    name: 'wallpaper-file-entry',
    apply: 'build',
    transformIndexHtml(html) {
      // A classic deferred script works directly from file://, including offline Web wallpapers.
      return html.replace('<script type="module" crossorigin', '<script defer')
        .replace('rel="stylesheet" crossorigin', 'rel="stylesheet"');
    },
  }],
});
