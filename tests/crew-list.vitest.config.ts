import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Isolated, read-only UI tests: no database startup or shared integration fixtures.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(process.cwd(), 'client/src') },
  },
  test: {
    environment: 'happy-dom',
    include: [
      'tests/unit/vessel-crew-list-filters.test.tsx',
      'tests/unit/vessel-crew-list-agent.test.ts',
    ],
  },
});
