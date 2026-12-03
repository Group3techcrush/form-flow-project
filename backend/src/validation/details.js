/**
 * Convert zod issues into `{ field, message }` pairs for the error envelope.
 * One entry per field (the first problem found), so clients get a clear message.
 */
export function zodIssuesToDetails(issues) {
  const seen = new Set();
  const details = [];
  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        if (seen.has(key)) continue;
        seen.add(key);
        details.push({ field: key, message: 'Unknown field' });
      }
      continue;
    }
    const field = issue.path.length ? issue.path.join('.') : 'body';
    if (seen.has(field)) continue;
    seen.add(field);
    details.push({ field, message: issue.message });
  }
  return details;
}
