/**
 * The one place that decides where the API lives.
 *
 * Development: Vite serves the UI on :5173 and the API is on :5000, so a relative URL
 * would hit the dev server and 404. The default below covers that.
 *
 * Production: set VITE_API_URL to an empty string and the app calls its own origin -
 * which is what the Docker image does, because the same Express process serves the
 * built client. That is the reason an unset value and an empty value must mean
 * different things, so this reads the raw env rather than using `||`.
 */
const configured = import.meta.env.VITE_API_URL;

// A production build with no explicit API URL must call its own origin. Falling back to
// localhost there is how a deployed app ends up asking the visitor's machine for data -
// which is exactly what happens when a host injects no build-time variable (Vercel,
// most static hosts). In development the API really is on another port.
const fallback = import.meta.env.PROD ? "" : "http://localhost:5000";

export const API_BASE =
  configured === undefined
    ? fallback
    : String(configured).replace(/\/+$/, "");

/** Same-origin calls need no prefix; keep the join in one place. */
export function apiUrl(path) {
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}
