// Calls to the Worli Dairy API with the admin's token. Errors carry the server's message.
import { getSession, setSession } from './auth';

export const API_URL = (import.meta.env.VITE_API_URL || 'https://worli-dairy-api-1u9h.onrender.com').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const token = getSession()?.token;
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server. Check your connection (the free server can take ~40 s to wake up).');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 401 && token) setSession(null);
    const e = data?.error || {};
    // Field errors from validation, e.g. "reason: Please give a reason".
    const fields = Array.isArray(e.details) ? e.details.map((d) => d.message).join('. ') : '';
    throw new ApiError(res.status, e.code || 'error', fields || e.message || 'Something went wrong', e.details);
  }
  return res;
}

export async function api(path, options) {
  const res = await request(path, options);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Downloads a file the API returns (the demand CSV), with the admin's token.
export async function download(path, filename) {
  const blob = await (await request(path)).blob();
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
