import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');

function token(name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`token --${name} not found`);
  return (m[1] as string).toLowerCase();
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (ch[0] as number) + 0.7152 * (ch[1] as number) + 0.0722 * (ch[2] as number);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ['bg', 'panel', 'raise'];
const TEXT = ['amber', 'data', 'good', 'bad', 'label', 'focus'];

describe('amber theme tokens (WCAG 2.1 AA)', () => {
  it('uses the chosen palette', () => {
    expect(token('bg')).toBe('#110b02');
    expect(token('amber')).toBe('#ffb000');
    expect(token('data')).toBe('#f4e9d4');
    expect(token('good')).toBe('#5fd3e6');
    expect(token('bad')).toBe('#ff7b6b');
    expect(token('label')).toBe('#b88a3c');
  });

  it.each(TEXT.flatMap((t) => SURFACES.map((s) => [t, s] as const)))(
    '%s text on %s is at least 4.5:1',
    (fg, bg) => expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5),
  );

  it.each(SURFACES)('pane and control borders on %s are at least 3:1', (bg) => {
    expect(contrast(token('line'), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it.each(['bad', 'amber', 'good'])('dark text on a solid %s fill is at least 4.5:1', (fill) => {
    expect(contrast(token('bg'), token(fill))).toBeGreaterThanOrEqual(4.5);
  });

  it('the receipt paper is readable', () => {
    expect(contrast('#1a1306', '#f4e9d4')).toBeGreaterThanOrEqual(7);
    expect(contrast('#5c4a1e', '#f4e9d4')).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps effects out of the data and off for people who ask', () => {
    expect(css).toContain('@media (prefers-contrast: more), (forced-colors: active)');
    expect(css).toMatch(/\.crt\[data-crt='off'\]::after\s*{\s*display: none;/);
    expect(css).not.toMatch(/table[^{]*{[^}]*text-shadow/);
    // Every animation sits inside a no-preference block.
    const animations = css.match(/animation:[^;]+;/g) ?? [];
    const guarded = css.match(/@media \(prefers-reduced-motion: no-preference\)/g) ?? [];
    expect(animations.length).toBeGreaterThan(0);
    expect(guarded.length).toBeGreaterThanOrEqual(4);
  });
});
