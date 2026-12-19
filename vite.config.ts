import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Content-Security-Policy for production builds (Electron, Android WebView, browser).
 * - scripts: the app itself, plus cdn.jsdelivr.net, which is where the on-device embedding runtime
 *   (ONNX Runtime Web, used by transformers.js) loads its WebAssembly module from.
 * - connect: https only (Anthropic in the browser dev build, Hugging Face for the one-time model download).
 *   In the Windows and Android apps, AI requests do not go through the page at all: the native side makes them.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https: blob: data:",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

const cspPlugin = () => ({
  name: 'pl-csp',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || pkg.version) },
  plugins: [react(), cspPlugin()],
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500, target: 'es2022' },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'] },
});
