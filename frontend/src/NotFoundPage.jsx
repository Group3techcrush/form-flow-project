import { useEffect } from 'react'
import { ButtonLink } from './components/ui/index.js'
import Footer from './components/Footer.jsx'
import Header from './components/Header.jsx'

/** Any address that is not a FormFlow page. */
export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page not found · FormFlow'
  }, [])
  return (
    <>
      <Header />
      <main className="page page--narrow" id="main">
        <section className="card">
          <h1 className="contact-form__title">This page does not exist</h1>
          <p className="intro__lead">The link may be old or mistyped.</p>
          <p>
            <ButtonLink to="/">Go to the contact page</ButtonLink>
          </p>
        </section>
      </main>
      <Footer />
    </>
  )
}
