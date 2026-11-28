(() => {
  let csrfToken = null;

  async function fetchApi(url, options) {
    try {
      return await fetch(url, options);
    } catch {
      throw new Error('Cannot reach the Cue Club server. Start it with "npm start" and open http://localhost:3000.');
    }
  }

  async function getCsrfToken() {
    const response = await fetchApi('/api/auth/csrf');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not start a secure session.');
    csrfToken = data.csrfToken;
  }

  async function api(url, options) {
    const config = options || {};
    const method = (config.method || 'GET').toUpperCase();
    const headers = new Headers(config.headers || {});
    if (config.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (!csrfToken) await getCsrfToken();
      headers.set('X-CSRF-Token', csrfToken);
    }

    const response = await fetchApi(url, { ...config, method, headers });
    const data = await response.json().catch(() => ({}));
    if (data.csrfToken) csrfToken = data.csrfToken;
    if (!response.ok) {
      const error = new Error(data.error || 'The request could not be completed.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  window.api = api;
})();
