/**
 * Length in Unicode characters (code points), exactly as the API counts:
 * zod's .min() and .max() and PostgreSQL's char_length() both count code points.
 * JavaScript's string.length counts UTF-16 units, so an emoji would count as 2.
 */
export const countChars = (text) => [...(text ?? '')].length
