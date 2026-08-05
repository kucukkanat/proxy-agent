/**
 * Copy buttons for code blocks. Delegated from the document so the markup stays
 * inert HTML — nothing to wire up per block, and blocks added later still work.
 */
const RESET_MS = 1600

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy]')
  if (button === null) return

  const code = button.parentElement?.querySelector('code')
  if (code == null) return

  const label = button.querySelector('[data-copy-label]')
  try {
    await navigator.clipboard.writeText(code.textContent ?? '')
  } catch {
    // Clipboard access can be denied (insecure origin, permissions); say so
    // rather than silently pretending the copy worked.
    button.dataset.state = 'error'
    if (label !== null) label.textContent = 'Failed'
    setTimeout(() => {
      delete button.dataset.state
      if (label !== null) label.textContent = 'Copy'
    }, RESET_MS)
    return
  }

  button.dataset.state = 'copied'
  if (label !== null) label.textContent = 'Copied'
  setTimeout(() => {
    delete button.dataset.state
    if (label !== null) label.textContent = 'Copy'
  }, RESET_MS)
})
