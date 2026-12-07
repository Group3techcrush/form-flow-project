/**
 * CSV helpers for the admin export. Every field is quoted. Values that a
 * spreadsheet would treat as a formula (=, +, -, @, tab, carriage return)
 * get a leading apostrophe (OWASP "CSV injection").
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvField(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values) {
  return `${values.map(csvField).join(',')}\r\n`;
}

/** UTF-8 byte order mark so Excel detects the encoding. */
export const CSV_BOM = '﻿';
