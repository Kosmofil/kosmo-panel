import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2021',
    outDir: 'dist',
    lib: {
      entry: 'src/kosmo-panel.js',
      formats: ['es'],
      fileName: () => 'kosmo-panel.js',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
    minify: true,
  },
});