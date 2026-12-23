import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/calcudora-pola-imp-3d/' : '/',
  plugins: [react()],
  optimizeDeps: {
    include: ['fflate', 'saxes', 'three/examples/jsm/loaders/STLLoader.js'],
  },
  test: { include: ['src/**/*.test.ts'] },
});