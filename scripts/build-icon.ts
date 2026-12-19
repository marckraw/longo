// Turns build/icon.svg into build/icon.icns, the icon the packaged app carries.
// Run it with `pnpm icon` after changing the drawing, and commit both files: a
// release is built from the .icns as it is, so the build machine needs neither
// of the two programs this uses.
//
// It needs rsvg-convert (`brew install librsvg`) to draw the SVG, and iconutil,
// which comes with macOS, to put the sizes together.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const drawing = resolve('build/icon.svg');
const icon = resolve('build/icon.icns');

/** The sizes macOS asks an app's icon for, in points, each at one and at two pixels a point. */
const POINTS = [16, 32, 128, 256, 512];

const folder = mkdtempSync(join(tmpdir(), 'longo-icon-'));
const iconset = join(folder, 'icon.iconset');
mkdirSync(iconset);
try {
  for (const points of POINTS) {
    for (const scale of [1, 2]) {
      const pixels = String(points * scale);
      const name = `icon_${points}x${points}${scale === 2 ? '@2x' : ''}.png`;
      execFileSync('rsvg-convert', [
        '-w',
        pixels,
        '-h',
        pixels,
        drawing,
        '-o',
        join(iconset, name),
      ]);
    }
  }
  execFileSync('iconutil', ['--convert', 'icns', '--output', icon, iconset]);
} finally {
  rmSync(folder, { recursive: true, force: true });
}

process.stdout.write(`Wrote ${icon}\n`);
