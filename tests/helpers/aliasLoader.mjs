// Node loader for tests: resolves the app's '@/x' imports to src/x(.js),
// as Vite does, so modules like lib/strategies.js run under `node --test`.
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) {
    const base = SRC + specifier.slice(2);
    for (const p of [base, `${base}.js`, `${base}/index.js`]) {
      if (existsSync(p) && !p.endsWith('/')) return next(pathToFileURL(p).href, context);
    }
  }
  return next(specifier, context);
}
