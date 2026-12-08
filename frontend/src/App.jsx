import './App.css'
import Footer from './components/Footer.jsx'
import Header from './components/Header.jsx'
import { ButtonLink } from './components/ui/index.js'

// Only signed in users can send a message (DECISIONS D-66). The form itself
// lives on the dashboard; a signed out visitor who opens it is asked to sign in
// first and comes back to it afterwards.
const WRITE = '/dashboard/new'

export default function App() {
  return (
    <>
      <a className="skip-link" href="#contact">
        Skip to contact
      </a>
      <Header />
      <main className="page" id="main">
        <section className="intro" aria-labelledby="page-title">
          <h1 id="page-title">Get in touch with FormFlow</h1>
          <p className="intro__lead">
            Questions about FormFlow, a demo, or pricing? Send us a message and our team will reply within one
            business day.
          </p>
        </section>
        <section id="contact" className="card contact-gate" tabIndex={-1} aria-labelledby="contact-title">
          <h2 id="contact-title" className="contact-form__title">
            Send us a message
          </h2>
          <p>
            Sign in to write to our team. Every message you send is kept on your own dashboard, where you can see when
            our team has read it.
          </p>
          <div className="contact-gate__actions">
            <ButtonLink to={WRITE} block>
              Sign in and write a message
            </ButtonLink>
            <ButtonLink to={`/register?next=${encodeURIComponent(WRITE)}`} variant="secondary" block>
              Create a free account
            </ButtonLink>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
