#!/usr/bin/env node
/**
 * Offline 3D Marine Creature Flipbook Baker for Blue Hole Focus.
 *
 * Spawns local Vite dev server + Headless Chrome (Apple Metal WebGL 2.0), renders all
 * 100 sculpted 3D species (plus inflated variants for pufferfish) at full clearcoat PBR
 * quality into 12-frame transparent WebP sprite sheets in `public/sprites/`, and
 * writes `src/core/fish3d/spriteManifest.ts` with exact projected world dimensions.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SPRITES_DIR = path.join(ROOT, 'public', 'sprites');
const MANIFEST_PATH = path.join(ROOT, 'src', 'core', 'fish3d', 'spriteManifest.ts');
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForCdpTarget(cdpPort, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // Retry until Chrome debugger is listening
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Chrome DevTools Protocol on port ${cdpPort}`);
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const events = new Map();

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej, method });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        on(method, handler) {
          if (!events.has(method)) events.set(method, new Set());
          events.get(method).add(handler);
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener('error', (err) => reject(err));

    ws.addEventListener('message', (msg) => {
      const payload = JSON.parse(String(msg.data));
      if (payload.id) {
        const p = pending.get(payload.id);
        if (p) {
          pending.delete(payload.id);
          if (payload.error) {
            p.rej(new Error(`${p.method}: ${payload.error.message}`));
          } else {
            p.res(payload.result);
          }
        }
      } else if (payload.method) {
        const handlers = events.get(payload.method);
        if (handlers) {
          for (const h of handlers) h(payload.params);
        }
      }
    });
  });
}

async function evalJs(cdp, expression) {
  const out = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (out.exceptionDetails) {
    const desc =
      out.exceptionDetails.exception?.description ||
      out.exceptionDetails.text ||
      'Unknown script exception';
    throw new Error(`Browser eval failed: ${desc}`);
  }
  return out.result?.value;
}

async function run() {
  if (!fs.existsSync(CHROME_BIN)) {
    throw new Error(`Chrome not found at ${CHROME_BIN}`);
  }

  const vitePort = await getFreePort();
  const cdpPort = await getFreePort();
  const chromeTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blue-hole-baker-'));

  let viteProc = null;
  let chromeProc = null;
  let cdp = null;

  try {
    console.log(`Starting Vite dev server on 127.0.0.1:${vitePort}...`);
    viteProc = spawn(
      process.execPath,
      [
        path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
        '--host',
        '127.0.0.1',
        '--port',
        String(vitePort),
        '--strictPort',
      ],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const bakerUrl = `http://127.0.0.1:${vitePort}/scripts/bake-sprites.html`;
    await waitForHttp(bakerUrl);

    console.log(`Launching Headless Chrome (Apple Metal WebGL2) on CDP port ${cdpPort}...`);
    chromeProc = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${chromeTmpDir}`,
        '--use-gl=angle',
        '--use-angle=metal',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=640,640',
        bakerUrl,
      ],
      { cwd: ROOT, stdio: ['ignore', 'ignore', 'ignore'] },
    );

    const target = await waitForCdpTarget(cdpPort);
    cdp = await createCdpClient(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    // Wait until baker script finishes initializing Three.js studio
    const readyStart = Date.now();
    while (true) {
      const ready = await evalJs(cdp, 'Boolean(window.__BAKE_READY__)');
      if (ready) break;
      if (Date.now() - readyStart > 25000) {
        throw new Error('Timed out waiting for window.__BAKE_READY__');
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    const rendererName = await evalJs(cdp, 'window.__BAKE_RENDERER__');
    const speciesList = await evalJs(cdp, 'window.__BAKE_SPECIES_META__');
    console.log(`WebGL Renderer: ${rendererName}`);
    console.log(`Baking ${speciesList.length} marine species (+ inflated puffers)...`);

    fs.mkdirSync(SPRITES_DIR, { recursive: true });
    for (const existing of fs.readdirSync(SPRITES_DIR)) {
      if (existing.endsWith('.webp')) {
        fs.unlinkSync(path.join(SPRITES_DIR, existing));
      }
    }

    const manifest = {};
    let totalBytes = 0;
    let fileCount = 0;
    let maxFileBytes = 0;
    let maxFileName = '';
    let clippedList = [];

    for (let i = 0; i < speciesList.length; i += 1) {
      const meta = speciesList[i];
      const res = await evalJs(cdp, `window.__BAKE_SPECIES__(${i}, 'normal')`);
      const fileName = `${meta.id}.webp`;
      const b64 = res.dataUrl.slice('data:image/webp;base64,'.length);
      const buf = Buffer.from(b64, 'base64');
      fs.writeFileSync(path.join(SPRITES_DIR, fileName), buf);

      totalBytes += buf.length;
      fileCount += 1;
      if (buf.length > maxFileBytes) {
        maxFileBytes = buf.length;
        maxFileName = fileName;
      }
      if (res.clipped) clippedList.push(fileName);

      const entry = {
        id: meta.id,
        file: fileName,
        frameW: res.frameW,
        frameH: res.frameH,
        frames: res.frames,
        worldW: res.worldW,
        worldH: res.worldH,
        anchorX: res.anchorX,
        anchorY: res.anchorY,
        upright: res.upright,
        hitRadiusScale: res.hitRadiusScale,
        tankScaleMult: res.tankScaleMult,
      };

      if (meta.kind === 'pufferfish') {
        const infRes = await evalJs(cdp, `window.__BAKE_SPECIES__(${i}, 'inflated')`);
        const infName = `${meta.id}-inflated.webp`;
        const infB64 = infRes.dataUrl.slice('data:image/webp;base64,'.length);
        const infBuf = Buffer.from(infB64, 'base64');
        fs.writeFileSync(path.join(SPRITES_DIR, infName), infBuf);

        totalBytes += infBuf.length;
        fileCount += 1;
        if (infBuf.length > maxFileBytes) {
          maxFileBytes = infBuf.length;
          maxFileName = infName;
        }
        if (infRes.clipped) clippedList.push(infName);

        entry.inflatedFile = infName;
        entry.inflatedFrameW = infRes.frameW;
        entry.inflatedFrameH = infRes.frameH;
        entry.inflatedWorldW = infRes.worldW;
        entry.inflatedWorldH = infRes.worldH;
        entry.inflatedAnchorX = infRes.anchorX;
        entry.inflatedAnchorY = infRes.anchorY;
      }

      manifest[meta.id] = entry;

      if ((i + 1) % 20 === 0 || i === speciesList.length - 1) {
        console.log(`  Baked ${i + 1}/${speciesList.length} (${meta.id})`);
      }
    }

    const manifestSource = `/* eslint-disable */
// Auto-generated by scripts/bake-fish-sprites.mjs — do not edit manually.

export interface FishSpriteManifestEntry {
  id: string;
  file: string;
  frameW: number;
  frameH: number;
  frames: number;
  worldW: number;
  worldH: number;
  anchorX: number;
  anchorY: number;
  upright: boolean;
  hitRadiusScale: number;
  tankScaleMult: number;
  inflatedFile?: string;
  inflatedFrameW?: number;
  inflatedFrameH?: number;
  inflatedWorldW?: number;
  inflatedWorldH?: number;
  inflatedAnchorX?: number;
  inflatedAnchorY?: number;
}

export const FISH_SPRITE_MANIFEST: Readonly<Record<string, FishSpriteManifestEntry>> = ${JSON.stringify(
      manifest,
      null,
      2,
    )};

export function getFishSpriteEntry(speciesId: string): FishSpriteManifestEntry | undefined {
  return FISH_SPRITE_MANIFEST[speciesId];
}

export function hasBakedFishSprite(speciesId: string): boolean {
  return Boolean(FISH_SPRITE_MANIFEST[speciesId]);
}
`;

    fs.writeFileSync(MANIFEST_PATH, manifestSource, 'utf8');

    const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
    const avgKb = (totalBytes / Math.max(1, fileCount) / 1024).toFixed(1);
    const maxKb = (maxFileBytes / 1024).toFixed(1);

    console.log('');
    console.log(`Done! Baked ${fileCount} WebP sprite sheets into public/sprites/`);
    console.log(`Manifest written: ${MANIFEST_PATH}`);
    console.log(`Total size: ${totalMb} MB | Avg: ${avgKb} KB | Max: ${maxFileName} (${maxKb} KB)`);
    console.log(`Clipped sprites: ${clippedList.length}${clippedList.length ? ` (${clippedList.join(', ')})` : ''}`);

    if (clippedList.length > 0) {
      throw new Error(`Some sprites clipped at frame boundaries: ${clippedList.join(', ')}`);
    }
  } finally {
    try {
      cdp?.close();
    } catch {
      // Ignore cleanup
    }
    if (chromeProc && !chromeProc.killed) {
      chromeProc.kill('SIGKILL');
    }
    if (viteProc && !viteProc.killed) {
      viteProc.kill('SIGTERM');
    }
    try {
      fs.rmSync(chromeTmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
