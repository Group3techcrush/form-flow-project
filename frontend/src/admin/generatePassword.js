const GENERATED_LENGTH = 20
// No look alike characters (0 and O, 1 and l and I), so a password read aloud or copied by hand stays right.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

/**
 * A random password from the browser's secure generator. 56 symbols ^ 20 is
 * about 116 bits. Rejection sampling keeps every symbol equally likely.
 */
export function generatePassword(length = GENERATED_LENGTH) {
  const limit = Math.floor(2 ** 32 / ALPHABET.length) * ALPHABET.length
  const out = []
  const word = new Uint32Array(1)
  while (out.length < length) {
    window.crypto.getRandomValues(word)
    if (word[0] < limit) out.push(ALPHABET[word[0] % ALPHABET.length])
  }
  return out.join('')
}
