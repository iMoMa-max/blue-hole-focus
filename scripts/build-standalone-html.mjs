import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'release', '蓝洞水族馆.html');

// 1. Bundle & minify CSS
const cssResult = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'index.css')],
  bundle: true,
  minify: true,
  write: false,
  charset: 'utf8',
});
const cssText = cssResult.outputFiles[0].text.replace(/<\/style/gi, '<\\/style');

// 2. Bundle & minify React/TS application as classic IIFE (works offline via file:// without CORS errors)
const jsResult = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'main.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  charset: 'utf8',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  loader: {
    '.css': 'empty',
  },
  write: false,
});
const jsText = jsResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

// 3. Assemble self-contained single-file HTML preserving all iPad / mobile meta tags & favicon
// Use replacer callbacks to prevent String.prototype.replace from interpreting `$&` / `$'` in minified code
const indexTemplate = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const html = indexTemplate
  .replace('</head>', () => `    <style>${cssText}</style>\n  </head>`)
  .replace(
    '<script type="module" src="/src/main.tsx"></script>',
    () => `<script>${jsText}</script>`,
  );

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, html, 'utf8');

const sizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`✅ 单文件独立 HTML 版本已生成：${OUT_FILE} (${sizeKb} KB)`);
