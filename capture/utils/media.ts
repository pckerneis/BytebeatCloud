import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';

export const OUTPUT_DIR = join(process.cwd(), 'public/images/changelog');

/** Images are shown at most 600 CSS pixels wide on the changelog page: 1200 covers 2x screens. */
const MAX_WIDTH = 1200;
/** Above this, an image is too heavy for the changelog page. */
const SIZE_BUDGET = 500 * 1024;

type Clip = { x: number; y: number; width: number; height: number };

async function clipOf(
  page: Page,
  target: Locator | Locator[] | undefined,
  padding: number,
): Promise<Clip> {
  const viewport = page.viewportSize()!;
  if (!target) {
    return { x: 0, y: 0, width: viewport.width, height: viewport.height };
  }
  const targets = Array.isArray(target) ? target : [target];
  if (targets.length === 1) await targets[0].scrollIntoViewIfNeeded();

  // Frame all targets together.
  const boxes = await Promise.all(targets.map((t) => t.boundingBox()));
  if (boxes.some((box) => !box)) throw new Error('[capture] Target is not visible');
  const left = Math.min(...boxes.map((box) => box!.x));
  const top = Math.min(...boxes.map((box) => box!.y));
  const right = Math.max(...boxes.map((box) => box!.x + box!.width));
  const bottom = Math.max(...boxes.map((box) => box!.y + box!.height));

  const x = Math.max(0, Math.floor(left - padding));
  const y = Math.max(0, Math.floor(top - padding));
  return {
    x,
    y,
    width: Math.min(viewport.width, Math.ceil(right + padding)) - x,
    height: Math.min(viewport.height, Math.ceil(bottom + padding)) - y,
  };
}

function report(name: string) {
  const path = join(OUTPUT_DIR, `${name}.webp`);
  const size = statSync(path).size;
  const kb = Math.round(size / 1024);
  const warning = size > SIZE_BUDGET ? ` — over the ${SIZE_BUDGET / 1024} KB budget` : '';
  console.log(`[capture] ${name}.webp: ${kb} KB${warning}`);
}

async function resize(frame: Buffer): Promise<Buffer> {
  return sharp(frame).resize({ width: MAX_WIDTH, withoutEnlargement: true }).png().toBuffer();
}

export interface CaptureOptions {
  /** Element, or elements together, to frame. Defaults to the whole viewport. */
  target?: Locator | Locator[];
  /** Space kept around the target, in CSS pixels. */
  padding?: number;
}

/** Saves a still image as public/images/changelog/<name>.webp. */
export async function captureStill(page: Page, name: string, options: CaptureOptions = {}) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const clip = await clipOf(page, options.target, options.padding ?? 0);
  const frame = await page.screenshot({ clip });
  await sharp(await resize(frame))
    .webp({ quality: 82, effort: 6 })
    .toFile(join(OUTPUT_DIR, `${name}.webp`));
  report(name);
}

export interface AnimationOptions extends CaptureOptions {
  /** Keeps recording this long after the scenario ends. */
  tailMs?: number;
  /** How long the last frame stays on screen before the loop restarts. */
  holdMs?: number;
  /** Minimum time between two frames. */
  frameIntervalMs?: number;
}

/**
 * Records the screen while `scenario` runs and saves it as an animated WebP,
 * public/images/changelog/<name>.webp. Frames keep their real timing; identical
 * consecutive frames are merged.
 *
 * The framed region is measured once, before the scenario: it must stay in place.
 */
export async function captureAnimation(
  page: Page,
  name: string,
  scenario: () => Promise<void>,
  options: AnimationOptions = {},
) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const clip = await clipOf(page, options.target, options.padding ?? 0);
  const interval = options.frameIntervalMs ?? 80;

  const frames: { image: Buffer; time: number }[] = [];
  let recording = true;
  const recorder = (async () => {
    while (recording) {
      const start = Date.now();
      // JPEG frames are much faster to take than PNG: more frames, smoother animations.
      const image = await page.screenshot({ clip, type: 'jpeg', quality: 92, caret: 'initial' });
      frames.push({ image, time: start });
      const elapsed = Date.now() - start;
      if (elapsed < interval) await page.waitForTimeout(interval - elapsed);
    }
  })();

  await scenario();
  await page.waitForTimeout(options.tailMs ?? 500);
  recording = false;
  await recorder;

  const merged: { image: Buffer; delay: number }[] = [];
  frames.forEach((frame, i) => {
    const next = frames[i + 1];
    const delay = next ? next.time - frame.time : options.holdMs ?? 2000;
    const previous = merged[merged.length - 1];
    if (previous && previous.image.equals(frame.image)) {
      previous.delay += delay;
    } else {
      merged.push({ image: frame.image, delay });
    }
  });
  // The last frame is the one people read: give it the hold time even if it was merged.
  merged[merged.length - 1].delay = Math.max(
    merged[merged.length - 1].delay,
    options.holdMs ?? 2000,
  );

  const resized = await Promise.all(merged.map((frame) => resize(frame.image)));
  await sharp(resized, { join: { animated: true } })
    .webp({
      quality: 75,
      effort: 6,
      loop: 0,
      delay: merged.map((frame) => Math.min(65535, Math.round(frame.delay))),
    })
    .toFile(join(OUTPUT_DIR, `${name}.webp`));
  console.log(`[capture] ${name}.webp: ${merged.length} frames`);
  report(name);
}
