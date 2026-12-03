import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Maps a logical client asset name ("app.css") to the URL to serve it from. */
export type AssetResolver = (logical: string) => string;

/**
 * Resolves logical client asset names ("app.css", "boot.js") to the hashed
 * filenames produced by scripts/build-client.mjs. Hashed names mean the build
 * output can be cached forever without a deploy ever serving stale assets. In
 * production the manifest is read once; in development it re-reads when the
 * file changes so the esbuild watcher's output is picked up without restarting
 * the server.
 */
export function createAssetResolver(publicDir: string, isProduction: boolean): AssetResolver {
  const manifestPath = path.join(publicDir, 'build', 'manifest.json');
  let cache: Record<string, string> | null = null;
  let cachedMtimeMs = 0;
  const warned = new Set<string>();

  return (logical: string): string => {
    try {
      if (!cache || !isProduction) {
        const mtimeMs = statSync(manifestPath).mtimeMs;
        if (!cache || mtimeMs !== cachedMtimeMs) {
          cache = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
          cachedMtimeMs = mtimeMs;
        }
      }
      const mapped = cache[logical];
      if (mapped) return mapped;
    } catch {
      // Manifest missing (client build not run yet) — fall through to the
      // unhashed path so the server still boots; the warning below explains
      // the 404s the browser will see.
    }
    if (!warned.has(logical)) {
      console.warn(`[assets] manifest has no entry for "${logical}" — run the client build`);
      warned.add(logical);
    }
    return `/build/${logical}`;
  };
}
