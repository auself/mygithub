(function () {
  "use strict";
  const PREFIX = "mytools:";
  window.MyToolsUtils = {
    read(key, fallback) {
      try { const raw = localStorage.getItem(PREFIX + key); return raw === null ? fallback : JSON.parse(raw); }
      catch (error) { console.warn("My Tools storage read failed:", error); return fallback; }
    },
    write(key, value) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; }
      catch (error) { console.warn("My Tools storage write failed:", error); return false; }
    },
    escapeHTML(value) {
      return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
    },
    greeting(date = new Date()) {
      const hour = date.getHours();
      return hour < 12 ? "Good morning!" : hour < 18 ? "Good afternoon!" : "Good evening!";
    },
    icon(name) {
      return window.lucide && window.lucide.icons && window.lucide.icons[name] ? name : "circle-help";
    }
  };
})();
