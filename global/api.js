/* Shared API helpers.
   Never put private API keys or secrets in browser-side code.
   Use a secure backend/proxy for authenticated private services. */
(function () {
  "use strict";
  async function request(url, options = {}) {
    if (!/^https?:\/\//i.test(String(url))) throw new Error("API URL must use HTTP or HTTPS.");
    const config = { ...options, headers: { Accept: "application/json", ...(options.headers || {}) } };
    const response = await fetch(url, config);
    const contentType = response.headers.get("content-type") || "";
    const body = contentType.includes("application/json") ? await response.json() : await response.text();
    if (!response.ok) {
      const message = body && typeof body === "object" && body.message ? body.message : "Request failed (" + response.status + ").";
      throw new Error(message);
    }
    return body;
  }
  window.MyToolsAPI = { request };
})();
