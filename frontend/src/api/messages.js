/** User facing text for each failure. Never shows raw server or network detail. */
export function errorMessageFor(error) {
  switch (error?.code) {
    case 'VALIDATION_ERROR':
      return 'Please correct the highlighted fields and try again.'
    case 'RATE_LIMITED':
      return 'You have sent several messages in a short time. Please wait a minute and try again.'
    case 'SERVICE_UNAVAILABLE':
      return 'Our service is temporarily unavailable. Your message was not sent. Please try again in a few moments.'
    case 'NETWORK_ERROR':
      return 'We could not reach FormFlow. Check your internet connection and try again. Your message was not sent.'
    case 'TIMEOUT':
      return 'The request took too long. Your message may not have been sent. Please try again.'
    case 'PAYLOAD_TOO_LARGE':
      return 'Your message is too long. Please shorten it and try again.'
    default:
      return 'Something went wrong and your message was not sent. Please try again.'
  }
}
