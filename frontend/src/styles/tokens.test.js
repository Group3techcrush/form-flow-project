import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

/**
 * Every text and control colour pair in tokens.css meets WCAG 2.2 AA:
 * 4.5:1 for text, 3:1 for borders of controls and focus rings (SC 1.4.3, 1.4.11).
 * The values are read from the file, so a colour change that breaks AA fails here.
 */
// Tests run from the frontend folder (npm test, CI).
const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

function block(marker) {
  const match = css.match(new RegExp(`/\\* ${marker}:start \\*/([\\s\\S]*?)/\\* ${marker}:end \\*/`))
  if (!match) throw new Error(`Marker ${marker} not found in tokens.css`)
  return Object.fromEntries([...match[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map(([, name, hex]) => [name, hex]))
}

function luminance(hex) {
  const channel = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

const TEXT = 4.5
const NON_TEXT = 3

// [foreground, background, minimum]. Every pair the stylesheets actually draw.
const PAIRS = [
  ['text', 'bg', TEXT],
  ['text', 'surface', TEXT],
  ['text', 'surface-raised', TEXT],
  ['text', 'accent-soft', TEXT],
  ['text-muted', 'bg', TEXT],
  ['text-muted', 'surface', TEXT],
  ['text-muted', 'surface-raised', TEXT],
  ['text-muted', 'danger-soft', TEXT],
  ['text-muted', 'warning-soft', TEXT],
  ['accent', 'bg', TEXT],
  ['accent', 'surface', TEXT],
  ['accent', 'accent-soft', TEXT],
  ['accent-contrast', 'accent', TEXT],
  ['accent-contrast', 'accent-hover', TEXT],
  ['success', 'success-soft', TEXT],
  ['warning', 'warning-soft', TEXT],
  ['danger', 'danger-soft', TEXT],
  ['danger', 'surface', TEXT],
  ['border-strong', 'surface', NON_TEXT],
  ['border-strong', 'bg', NON_TEXT],
  ['focus', 'surface', NON_TEXT],
  ['focus', 'bg', NON_TEXT],
]

const themes = {
  light: block('theme:light'),
  dark: block('theme:dark'),
}
const realms = {
  'admin light': { ...themes.light, ...block('realm:admin-light') },
  'admin dark': { ...themes.dark, ...block('realm:admin-dark') },
}

describe('design tokens meet WCAG 2.2 AA contrast', () => {
  it('computes contrast like the WCAG formula', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })

  for (const [name, tokens] of Object.entries({ ...themes, ...realms })) {
    it.each(PAIRS)(`${name}: %s on %s is at least %s:1`, (fg, bg, min) => {
      expect(tokens[fg], `--${fg} missing`).toMatch(/^#/)
      expect(tokens[bg], `--${bg} missing`).toMatch(/^#/)
      expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(min)
    })
  }

  it('danger buttons are readable: white on light danger, page colour on dark danger', () => {
    expect(contrast('#ffffff', themes.light.danger)).toBeGreaterThanOrEqual(TEXT)
    expect(contrast(themes.dark.bg, themes.dark.danger)).toBeGreaterThanOrEqual(TEXT)
  })

  it('light and dark define the same tokens', () => {
    expect(Object.keys(themes.dark).sort()).toEqual(Object.keys(themes.light).sort())
  })
})
