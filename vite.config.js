import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built app works on GitHub Pages subpaths and any static host.
export default defineConfig({
  base: './',
  plugins: [react()],
});
