let customerCsrfToken = '';
let adminCsrfToken = '';

export function setCustomerCsrf(token: string) {
  customerCsrfToken = token || '';
}

export function setAdminCsrf(token: string) {
  adminCsrfToken = token || '';
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { isAdmin?: boolean; isFormData?: boolean } = {}
): Promise<T> {
  const { isAdmin = false, isFormData = false, headers: customHeaders, ...rest } = options;
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(customHeaders as Record<string, string> | undefined),
  };

  if (!isFormData) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }

  const csrf = isAdmin ? adminCsrfToken : customerCsrfToken;
  if (csrf && rest.method && rest.method.toUpperCase() !== 'GET') {
    headers['X-CSRF-Token'] = csrf;
  }

  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  const targetUrl = apiBase && url.startsWith('/api') ? `${apiBase}${url}` : url;

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      credentials: 'include',
      cache: 'no-store',
      ...rest,
      headers,
    });
  } catch {
    const err = new Error(
      'Unable to reach the server. Please check your internet connection, CORS settings, or try again shortly.'
    ) as Error & { status?: number; payload?: Record<string, unknown> };
    err.status = 0;
    throw err;
  }

  const text = await response.text();
  let data: Record<string, unknown> = {};
  let isJson = false;
  try {
    data = text ? JSON.parse(text) : {};
    isJson = true;
  } catch {
    data = { error: 'Unexpected non-JSON server response.' };
  }

  if (!response.ok || (text.trim().length > 0 && !isJson)) {
    let message = String(data.error || '').trim();
    if (!message || message === 'Unexpected non-JSON server response.') {
      if (response.status === 405) {
        message =
          'Method not allowed (405): the API endpoint rejected this request method. Ensure the backend Worker route for /api/* is deployed.';
      } else if (response.status === 503) {
        message = 'Service temporarily unavailable (503). Please ensure the database binding is connected.';
      } else if (!isJson && response.status >= 200 && response.status < 300) {
        message = `API returned HTML instead of JSON for ${url}. Ensure /api/* routes are handled by the backend server or Cloudflare Worker.`;
      } else {
        message = `Request failed (${response.status})`;
      }
    }
    const err = new Error(message) as Error & {
      status?: number;
      payload?: Record<string, unknown>;
    };
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}
