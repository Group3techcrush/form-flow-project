/** Row ids are UUIDs (version 7 for new rows). Anything else cannot exist, so it is a 404 without a query. */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
