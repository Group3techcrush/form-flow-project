import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => cleanup())

// findBy and waitFor give up after 1 s by default, which a busy machine can exceed. They still
// return as soon as the element appears, so a longer limit only matters when something is slow.
configure({ asyncUtilTimeout: 3000 })
