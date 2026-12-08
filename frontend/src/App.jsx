import './App.css'
import ContactForm from './components/ContactForm.jsx'
import Footer from './components/Footer.jsx'
import Header from './components/Header.jsx'
import { Link } from './router/Link.jsx'

export default function App() {
  return (
    <>
      <a className="skip-link" href="#contact">
        Skip to contact form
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
        <section id="contact" className="card" tabIndex={-1} aria-label="Contact form">
          <ContactForm />
          <p className="account-prompt">
            Want to follow up on your messages? <Link to="/login">Sign in</Link> or{' '}
            <Link to="/register">create a free account</Link> to see each message and when our team has read it. An
            account is optional.
          </p>
        </section>
      </main>
      <Footer />
    </>
  )
}
