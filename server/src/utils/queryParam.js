/**
 * Reads a query parameter that must be a single value.
 *
 * Express turns a repeated parameter into an array: ?deviceId=a&deviceId=b arrives as
 * ["a", "b"]. Every filter built from that silently changes meaning - Mongo matches
 * either id, so a chart labelled with one device can show two. It is a 400 instead,
 * the same way ?ruleId= and ?q= are handled.
 */
function readSingle(value, name) {
  if (value === undefined) return { value: undefined };

  if (typeof value !== "string") {
    return { error: `${name} must be a single value` };
  }

  return { value };
}

module.exports = { readSingle };
