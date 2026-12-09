import path from 'node:path';
const r = process.cwd();
export default {
  resolve: { alias: [
    { find: /^@shared\//, replacement: path.resolve(r, 'shared') + '/' },
    { find: /^@server\//, replacement: path.resolve(r, 'server') + '/' },
    { find: /^@\//, replacement: path.resolve(r, 'client/src') + '/' },
  ] },
  test: { environment: 'node', globals: true, testTimeout: 30000, include: ['tests/unit/**/*.test.ts'] },
};
