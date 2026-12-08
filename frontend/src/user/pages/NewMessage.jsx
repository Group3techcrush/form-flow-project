import { useState } from 'react'
import ContactForm from '../../components/ContactForm.jsx'
import { ButtonLink, Card, FormAlert } from '../../components/ui/index.js'
import { Link } from '../../router/Link.jsx'
import { LIMITS } from '../../validation/limits.js'
import { countChars } from '../../validation/text.js'

/** The contact form, prefilled from the account. The sent message is linked to the account by the server. */
export default function NewMessage({ user }) {
  const [sent, setSent] = useState(null)
  // Prefill the name only when it also fits the contact form's limits.
  const nameFits = countChars(user.displayName) >= LIMITS.name.min && countChars(user.displayName) <= LIMITS.name.max
  return (
    <>
      {sent && (
        <div className="sent-confirmation">
          <FormAlert tone="success" message="Your message was sent and added to your dashboard." />
          <p>
            <Link to={`/dashboard/submissions/${sent.id}`}>View this message and its status</Link>
          </p>
        </div>
      )}
      <Card>
        <ContactForm
          title="Write to our team"
          initialValues={{ name: nameFits ? user.displayName : '', email: user.email }}
          onSent={setSent}
        />
      </Card>
      <p className="page-note">
        Messages sent while you are signed in are linked to your account. <ButtonLink to="/dashboard/submissions" variant="ghost" size="sm">See my messages</ButtonLink>
      </p>
    </>
  )
}
