import { useState } from 'react'
import './App.css'

function App() {
  
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    msg: '',
  })
  const [submitted, setSubmitted] = useState(false)

function handleChange(e) {
    const { name, value } = e.target
    if (submitted) setSubmitted(false)
    setFormData((prev) => ({ ...prev, [name]: value }))
  }
function handleSubmit(e) {
    e.preventDefault()

    const trimmed = {
      name: formData.name.trim(),
      email: formData.email.trim(),
      msg: formData.msg.trim(),
    }

    if (!trimmed.name || !trimmed.email || !trimmed.msg) return

    console.log('Form submitted:', trimmed)
    setSubmitted(true)
    setFormData({ name: '', email: '', msg: '' })
  }
 
  return (
   <main>
      <form onSubmit={handleSubmit}>
        <div className="name">
          <label htmlFor="name">Name</label>
          <input
            type="text"
            id="name"
            name="name"
            value={formData.name}
            onChange={handleChange}
            required
          />
        </div>

        <div className="email">
          <label htmlFor="email">Email</label>
          <input
            type="email"
            id="email"
            name="email"
            value={formData.email}
            onChange={handleChange}
            required
          />
        </div>

        <div className="msg">
          <label htmlFor="msg">Message</label>
          <textarea
            id="msg"
            name="msg"
            value={formData.msg}
            onChange={handleChange}
            required
          />
        </div>

        <button type="submit">Send Message</button>
      </form>

      {submitted && <p>Thanks! Your message has been sent.</p>}
    </main>
  )
}

export default App
