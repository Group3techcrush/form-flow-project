import axe from 'axe-core'

/**
 * Runs axe on the rendered page and returns the violations as readable lines,
 * so a failing test shows what is wrong and where. Colour contrast is off:
 * jsdom has no layout or computed colours (contrast is tested on the design
 * tokens in src/styles/tokens.test.js).
 */
export async function axeViolations(context = document.body) {
  const results = await axe.run(context, {
    resultTypes: ['violations'],
    rules: { 'color-contrast': { enabled: false } },
  })
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.help} at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}
