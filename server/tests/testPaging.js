/**
 * Page and limit parsing: the four rules every list endpoint needs.
 */
const assert = require("node:assert");
const { parsePaging } = require("../src/utils/paging");

// 1. Defaults
assert.deepStrictEqual(parsePaging({}), { page: 1, limit: 50, skip: 0 });
console.log("Test 1 passed: no params gives the first page at the default size");

// 2. Normal values
assert.deepStrictEqual(parsePaging({ page: "3", limit: "20" }), {
  page: 3,
  limit: 20,
  skip: 40,
});
console.log("Test 2 passed: page and limit are read, and skip follows");

// 3. Clamping
assert.strictEqual(parsePaging({ limit: "9999" }, { maxLimit: 200 }).limit, 200);
assert.strictEqual(parsePaging({ limit: "0" }).limit, 1);
assert.strictEqual(parsePaging({ limit: "-5" }).limit, 1);
assert.strictEqual(parsePaging({ page: "0" }).page, 1);
assert.strictEqual(parsePaging({ page: "-3" }).page, 1);
console.log("Test 3 passed: out-of-range values are clamped, not passed through");

// 4. Nonsense falls back instead of becoming NaN, which would make skip NaN too
assert.deepStrictEqual(parsePaging({ page: "two", limit: "lots" }), {
  page: 1,
  limit: 50,
  skip: 0,
});
console.log("Test 4 passed: non-numeric values fall back to the defaults");

// 5. Fractions are truncated
assert.deepStrictEqual(parsePaging({ page: "2.9", limit: "10.7" }), {
  page: 2,
  limit: 10,
  skip: 10,
});
console.log("Test 5 passed: fractions are truncated");

// 6. A custom default is honoured
assert.strictEqual(parsePaging({}, { defaultLimit: 10 }).limit, 10);
console.log("Test 6 passed: the caller can set its own default");

console.log("\nAll paging tests passed!");
