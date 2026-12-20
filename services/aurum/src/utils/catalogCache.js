/**
 * Tiny in-memory cache for public catalog reads (product list, product by
 * slug, site settings). These are read on every storefront visit but change
 * only when the admin saves, an order changes stock, or a review changes a
 * rating; each of those calls clear(). The short TTL is a safety net.
 */
const TTL_MS = 15_000;
const MAX_ENTRIES = 300;
const store = new Map();

async function remember(key, load) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  if (store.size >= MAX_ENTRIES) store.clear(); // bounded: junk slugs cannot grow memory
  const promise = Promise.resolve().then(load); // a real promise: Mongoose queries can only run once
  store.set(key, { at: Date.now(), promise });
  promise.catch(() => store.delete(key)); // never cache a failure
  return promise;
}

function clear() {
  store.clear();
}

module.exports = { remember, clear };
