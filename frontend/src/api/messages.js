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

/** Text for a dashboard view that failed to load (nothing was being sent, so no "your message" wording). */
export function viewErrorMessage(error) {
  switch (error?.code) {
    case 'SERVICE_UNAVAILABLE':
      return 'The service is down for a moment. Nothing is lost; please try again shortly.'
    case 'NETWORK_ERROR':
      return 'We could not reach FormFlow. Check your internet connection and try again.'
    case 'TIMEOUT':
      return 'This took too long to load. Please try again.'
    case 'RATE_LIMITED':
      return 'Too many requests in a short time. Please wait a minute and try again.'
    default:
      return 'Something went wrong while loading this. Please try again.'
  }
}
