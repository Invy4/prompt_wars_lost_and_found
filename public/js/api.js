/**
 * Escapes HTML special characters for safe template rendering.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeText(value) {
  const div = document.createElement('div');
  div.textContent = String(value ?? '');
  return div.innerHTML;
}

/**
 * Builds request headers including optional session Gemini API key.
 * @returns {Record<string, string>}
 */
export function getHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const sessionKey = sessionStorage.getItem('gemini_api_key');
  if (sessionKey) headers['x-gemini-api-key'] = sessionKey;
  return headers;
}

/**
 * Fetches JSON from backend API and throws readable operational errors.
 * @param {string} url
 * @param {RequestInit} [options]
 */
export async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...getHeaders(), ...(options.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
