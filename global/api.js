/* Shared API helpers and browser-local AI provider settings. */
(function () {
  "use strict";
  const SETTINGS_KEY = "mytools.ai-provider";
  function getAISettings() {
    try {
      const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return { endpoint: typeof value.endpoint === "string" ? value.endpoint : "", apiKey: typeof value.apiKey === "string" ? value.apiKey : "" };
    } catch (_) {
      return { endpoint: "", apiKey: "" };
    }
  }
  function saveAISettings(settings) {
    const endpoint = String(settings.endpoint || "").trim();
    const apiKey = String(settings.apiKey || "").trim();
    if (endpoint && !/^https?:\/\//i.test(endpoint)) throw new Error("Endpoint URL must start with http:// or https://.");
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ endpoint, apiKey }));
    return getAISettings();
  }
  function clearAISettings() {
    localStorage.removeItem(SETTINGS_KEY);
  }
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
  window.MyToolsAPI = { request, getAISettings, saveAISettings, clearAISettings };
})();