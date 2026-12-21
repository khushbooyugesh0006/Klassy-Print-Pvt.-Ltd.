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

  const response = await fetch(targetUrl, {
    credentials: 'include',
    cache: 'no-store',
    ...rest,
    headers,
  });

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
    const err = new Error(String(data.error || `Request failed (${response.status})`)) as Error & {
      status?: number;
      payload?: Record<string, unknown>;
    };
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}
