export const AUTH_UNAUTHORIZED_EVENT = 'govservice:auth-unauthorized';

const AUTH_401_IGNORED_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/change-password',
];

function notifyIfSessionInvalid(url, status, hadToken, message) {
  if (!hadToken) return;
  const path = String(url || '');
  if (status === 401 && !AUTH_401_IGNORED_PATHS.some((p) => path.startsWith(p))) {
    window.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT, { detail: { status, message } }));
  } else if (status === 403 && /deactivated/i.test(String(message || ''))) {
    window.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT, { detail: { status, message } }));
  }
}

export function getAuthToken() {
  return localStorage.getItem('token') || '';
}

export async function apiRequest(url, options = {}) {
  const token = getAuthToken();
  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : null;

  if (!response.ok) {
    const errMsg = data?.message || data?.error || `Request failed (${response.status})`;
    notifyIfSessionInvalid(url, response.status, Boolean(token), errMsg);
    const error = new Error(errMsg);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  if (data === null && String(url).startsWith('/api/')) {
    const error = new Error('Unexpected non-JSON response from server.');
    error.status = response.status;
    throw error;
  }

  return data;
}

export async function fetchProtectedBlob(url) {
  const token = getAuthToken();
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const errMsg = data?.message || `Download failed (${response.status})`;
    notifyIfSessionInvalid(url, response.status, Boolean(token), errMsg);
    const error = new Error(errMsg);
    error.status = response.status;
    throw error;
  }

  return response.blob();
}
