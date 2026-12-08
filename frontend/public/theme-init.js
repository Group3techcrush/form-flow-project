// Sets the colour theme before the first paint, so pages never flash the wrong theme.
// A separate file (not an inline script) because the Content Security Policy allows
// only scripts from this site. Keep the key and values in step with src/theme/theme.js.
;(function () {
  var choice = 'system'
  try {
    choice = window.localStorage.getItem('formflow-theme') || 'system'
  } catch {
    // Storage can be blocked; follow the system setting then.
  }
  var dark = choice === 'dark' || (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
})()
