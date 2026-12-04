import { useEffect, useState } from 'react'
import { getVersion } from '../api/client.js'

/** Shows the deployed release for traceability. Silent if the API is unreachable. */
export default function Footer() {
  const [release, setRelease] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    getVersion({ signal: controller.signal, timeoutMs: 5000 })
      .then((data) => {
        if (typeof data?.version === 'string') setRelease(data)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const shortCommit =
    release && typeof release.commit === 'string' && release.commit !== 'unknown' ? release.commit.slice(0, 7) : null

  return (
    <footer className="site-footer">
      <p>&copy; {new Date().getFullYear()} FormFlow</p>
      {release && (
        <p className="site-footer__version" data-testid="release">
          Version {release.version}
          {shortCommit && <> ({shortCommit})</>}
        </p>
      )}
    </footer>
  )
}
