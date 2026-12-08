/** Plain language for account and dashboard actions that failed. Never raw server detail. */
export function accountErrorMessage(error, { credentials = 'Incorrect email or password.' } = {}) {
  switch (error?.code) {
    case 'INVALID_CREDENTIALS':
      return credentials
    case 'VALIDATION_ERROR':
      return 'Please correct the highlighted fields and try again.'
    case 'RATE_LIMITED':
      return 'Too many attempts in a short time. Please wait a few minutes and try again.'
    case 'SERVICE_UNAVAILABLE':
      return 'FormFlow is temporarily unavailable. Nothing was changed. Please try again shortly.'
    case 'NETWORK_ERROR':
      return 'We could not reach FormFlow. Check your internet connection and try again.'
    case 'TIMEOUT':
      return 'This took too long. Please try again.'
    case 'FORBIDDEN':
      return 'This request was blocked for your safety. Reload the page and try again.'
    case 'UNAUTHORIZED':
      return 'Your session has ended. Please sign in again.'
    default:
      return 'Something went wrong. Please try again.'
  }
}
