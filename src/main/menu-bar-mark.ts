// Draws the mark beside the focus in the menu bar: a ring that empties
// clockwise from the top as the time goes, as in the sidebar, and a full dot
// once it is over. It is drawn here because it has a shape for every step.

/** How many shapes the ring has between full and empty. */
export const MARK_STEPS = 45;

// Lengths are in parts of the mark's width, from the drawing: 12 across in a box of 16.
const OUTER = 6 / 16;
const INNER = 4 / 16;
const DOT = 5.5 / 16;
/** How dark the part of the ring that has gone is, where 1 is solid. */
const GONE = 0.35;
/** Each pixel is looked at this many times each way, for smooth edges. */
const LOOKS = 4;

/** How solid the mark is at a point, seen from its middle. */
function solidAt(x: number, y: number, left: number | 'full'): number {
  const far = Math.hypot(x, y);
  if (left === 'full') {
    return far <= DOT ? 1 : 0;
  }
  if (far > OUTER || far < INNER) {
    return 0;
  }
  const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
  return turn < left ? 1 : GONE;
}

/**
 * The mark as black pixels with their solidity, four bytes each, row by row.
 * `left` is the part of the ring that is left, 0 to 1, or 'full' for the dot.
 */
export function markPixels(size: number, left: number | 'full'): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let solid = 0;
      for (let look = 0; look < LOOKS * LOOKS; look += 1) {
        const x = (column + ((look % LOOKS) + 0.5) / LOOKS) / size - 0.5;
        const y = (row + (Math.floor(look / LOOKS) + 0.5) / LOOKS) / size - 0.5;
        solid += solidAt(x, y, left);
      }
      pixels[(row * size + column) * 4 + 3] = Math.round((solid / (LOOKS * LOOKS)) * 255);
    }
  }
  return pixels;
}
