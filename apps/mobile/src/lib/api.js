// Small fetch wrapper for the Worli Dairy API. Adds the sign-in token and turns
// error responses into ApiError with the server's code, message and details.
import { useAuth } from './auth';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://worli-dairy-api-1u9h.onrender.com').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api(path, { method = 'GET', body, timeoutMs = 45000 } = {}) {
  const token = useAuth.getState().token;
  const controller = new AbortController();
  // Render's free server can take ~40 s to wake up, so be patient.
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    throw new ApiError(0, 'network', err.name === 'AbortError'
      ? 'The server is taking too long. Check your connection and try again.'
      : 'No internet connection. Check your network and try again.');
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && token) useAuth.getState().signOut();
    const e = data?.error || {};
    throw new ApiError(res.status, e.code || 'error', e.message || 'Something went wrong. Please try again.', e.details);
  }
  return data;
}
