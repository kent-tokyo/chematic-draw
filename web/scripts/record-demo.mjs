// Records the demo GIF shown at the top of the README files.
// Usage (from web/, needs ffmpeg on PATH): node scripts/record-demo.mjs [url]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'https://kent-tokyo.github.io/chematic-draw/';
const sample = fileURLToPath(new URL('../src/__tests__/fixtures/chemdraw-cdxml/beta-cypermethrin.cdxml', import.meta.url));
const output = fileURLToPath(new URL('../../docs/images/demo.gif', import.meta.url));
const frameDir = mkdtempSync(join(tmpdir(), 'chematic-demo-'));
const frames = [];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });
page.on('dialog', (dialog) => void dialog.accept());

let mouse = { x: 640, y: 500 };

// A screenshot has no mouse pointer and no narration, so draw both on the page.
async function overlay(caption, pressed) {
  await page.evaluate(({ caption, pressed, x, y }) => {
    const element = (id, css) => {
      let node = document.getElementById(id);
      if (!node) {
        node = document.createElement('div');
        node.id = id;
        node.style.cssText = `position:fixed;z-index:99999;pointer-events:none;${css}`;
        document.body.appendChild(node);
      }
      return node;
    };
    element('demo-caption', 'left:50%;top:4px;transform:translateX(-50%);padding:6px 22px;border-radius:999px;background:#1e6fb8;color:#fff;font:600 24px system-ui,sans-serif;white-space:nowrap').textContent = caption;
    const ring = element('demo-ring', 'width:36px;height:36px;border-radius:50%;background:rgba(30,111,184,.35)');
    ring.style.left = `${x - 18}px`;
    ring.style.top = `${y - 18}px`;
    ring.style.display = pressed ? 'block' : 'none';
    const pointer = element('demo-pointer', 'width:22px;height:30px');
    pointer.innerHTML = '<svg width="22" height="30" viewBox="0 0 22 30"><path d="M1 1v23l6-5 4 10 5-2-4-9h8z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    pointer.style.left = `${x}px`;
    pointer.style.top = `${y}px`;
  }, { caption, pressed, ...mouse });
}

async function frame(caption, seconds, pressed = false) {
  await overlay(caption, pressed);
  const file = join(frameDir, `${String(frames.length).padStart(3, '0')}.png`);
  await page.screenshot({ path: file });
  frames.push({ file, seconds });
}

async function moveTo(point, caption) {
  const from = mouse;
  for (let step = 1; step <= 5; step += 1) {
    const t = step / 5;
    const eased = t * t * (3 - 2 * t);
    mouse = { x: from.x + (point.x - from.x) * eased, y: from.y + (point.y - from.y) * eased };
    await page.mouse.move(mouse.x, mouse.y);
    await frame(caption, 0.08);
  }
}

async function center(locator) {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const button = (name) => page.getByRole('button', { name, exact: true });

await page.goto(new URL('?editor=1', url).href);
await page.waitForSelector('[data-testid=app-root][data-ready=true]', { timeout: 30000 });
await button('Dismiss quick start guide').click();
await button('Close sidebar').click();
await button('Switch to light theme').click();
await page.waitForTimeout(800);

const openCaption = '1. Open a ChemDraw file (.cdxml)';
await frame(openCaption, 0.8);
await moveTo(await center(button('Open')), openCaption);
await frame(openCaption, 0.4, true);
await page.getByTestId('browser-open-input').setInputFiles(sample);
await page.getByTestId('toolbar-summary').getByText('28a').waitFor();
await button('Fit structure to canvas').click();
await page.waitForTimeout(500);
await frame(openCaption, 2.2);

const editCaption = '2. Edit it in your browser';
await moveTo(await center(button('Oxygen atom')), editCaption);
await frame(editCaption, 0.4, true);
await button('Oxygen atom').click();
// The first chlorine label on the canvas, as a fraction of the 1280x720 viewport.
const chlorine = { x: 376, y: 445 };
await moveTo(chlorine, editCaption);
await frame(editCaption, 0.4, true);
await page.mouse.click(chlorine.x, chlorine.y);
// Focusing the canvas selects the first atom. Clear that so the result is shown
// without highlights: the first click focuses the canvas, the second deselects.
await button('Select tool').click();
await page.mouse.click(200, 620);
await page.waitForTimeout(600);
await page.mouse.click(200, 620);
await button('Close sidebar').click();
await page.waitForTimeout(500);
await frame(editCaption, 1.6);

const saveCaption = '3. Save as CDXML, MOL, SVG, PNG or PDF';
await moveTo(await center(page.getByTestId('browser-export-cdxml')), saveCaption);
await frame(saveCaption, 0.4, true);
const download = page.waitForEvent('download');
await page.getByTestId('browser-export-cdxml').click();
await download;
await page.waitForTimeout(300);
await frame(saveCaption, 2.4);

await browser.close();

const list = frames.map(({ file, seconds }) => `file '${file}'\nduration ${seconds}`).join('\n');
const listFile = join(frameDir, 'frames.txt');
writeFileSync(listFile, `${list}\nfile '${frames.at(-1).file}'\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
  '-vf', 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none',
  '-fps_mode', 'vfr', '-loop', '0', output], { stdio: 'inherit' });
rmSync(frameDir, { recursive: true });
console.log(`wrote ${output} (${frames.length} frames)`);
