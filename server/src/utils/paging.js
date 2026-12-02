/**
 * Reads page/limit from a query string without trusting it.
 *
 * Extracted so the clamping can be tested without a database: every list endpoint
 * needs the same four rules, and each one had written them slightly differently.
 */
function parsePaging(query = {}, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const requestedPage = Math.trunc(Number(query.page));
  const page = Number.isFinite(requestedPage) ? Math.max(requestedPage, 1) : 1;

  const requestedLimit = Math.trunc(Number(query.limit));
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), maxLimit)
    : defaultLimit;

  return { page, limit, skip: (page - 1) * limit };
}

module.exports = { parsePaging };
