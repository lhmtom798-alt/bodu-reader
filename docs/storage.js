// GitHub Pages projects can share an origin. Separate installations by path.
// This prevents accidental collisions, not access by other same-origin code.
export const namespace = 'bodu-reader:' + new URL('./', import.meta.url).pathname + ':'
export const records = {
  getItem(key) { return localStorage.getItem(namespace + key) },
  setItem(key, value) { localStorage.setItem(namespace + key, value) },
  removeItem(key) { localStorage.removeItem(namespace + key) }
}
