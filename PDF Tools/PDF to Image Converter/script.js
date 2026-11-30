(() => {
  "use strict";
  const MAX_BYTES = 100 * 1024 * 1024;
  const MAX_PAGES = 100;
  const state = { file: null, pageCount: 0, busy: false };
  const el = id => document.getElementById(id);
  const input = el("file-input");
  const dropZone = el("drop-zone");
  const convertButton = el("convert-button");
  const presets = {
    small: { dpi: "96", quality: 72 },
    balanced: { dpi: "150", quality: 82 },
    high: { dpi: "200", quality: 92 }
  };
  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    const units = ["KB", "MB", "GB"]; let value = bytes / 1024, index = 0;
    while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
    return value.toFixed(value >= 10 ? 1 : 2) + " " + units[index];
  }
  function status(message, type = "") {
    el("status").textContent = message;
    el("status").className = "status mt-3" + (type ? " " + type : "");
  }
  function progress(percent, label) {
    el("progress-wrap").classList.remove("d-none");
    el("progress-label").textContent = label;
    el("progress-percent").textContent = percent + "%";
    el("progress-bar").style.width = percent + "%";
    el("progress-wrap").querySelector(".progress").setAttribute("aria-valuenow", String(percent));
  }
  function setPreset(name) {
    if (!presets[name]) return;
    el("resolution").value = presets[name].dpi;
    el("quality").value = String(presets[name].quality);
    updateQuality();
  }
  function updateQuality() {
    el("quality-value").textContent = el("quality").value + "%";
    el("quality-wrap").classList.toggle("opacity-50", el("format").value === "image/png");
  }
  async function selectFile(file) {
    if (!file) return;
    if ((!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") || file.size === 0) {
      status("Please choose a valid, non-empty PDF file.", "error"); return;
    }
    if (file.size > MAX_BYTES) { status("The PDF is larger than the 100 MB limit.", "error"); return; }
    const signature = new TextDecoder().decode(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (!signature.includes("%PDF-")) { status("This file does not appear to contain a valid PDF header.", "error"); return; }
    if (!window.pdfjsLib) { status("PDF.js did not load. Connect to the internet and reload this page.", "error"); return; }
    try {
      const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() });
      const pdf = await task.promise;
      if (pdf.numPages > MAX_PAGES) { await pdf.destroy(); status("This tool currently supports PDFs with up to " + MAX_PAGES + " pages. Split the PDF first.", "error"); return; }
      state.file = file;
      state.pageCount = pdf.numPages;
      await pdf.destroy();
      el("file-name").textContent = file.name;
      el("file-details").textContent = formatBytes(file.size) + " · " + state.pageCount + (state.pageCount === 1 ? " page" : " pages");
      el("file-panel").classList.remove("d-none");
      el("progress-wrap").classList.add("d-none");
      status("");
    } catch (error) {
      console.error("PDF load failed:", error);
      state.file = null; state.pageCount = 0;
      status("Could not open this PDF. It may be damaged, encrypted, or unsupported.", "error");
    }
  }
  function parsePages(value, pageCount) {
    const parts = value.split(",").map(part => part.trim());
    if (!parts.length || parts.some(part => !part)) throw new Error("Enter page numbers or ranges, for example 1-3, 5.");
    const pages = new Set();
    for (const part of parts) {
      const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!match) throw new Error("Use a format such as 1-3, 5, 8-10.");
      const start = Number(match[1]), end = Number(match[2] || match[1]);
      if (start < 1 || end < start || end > pageCount) throw new Error("Page ranges must be between 1 and " + pageCount + ".");
      for (let page = start; page <= end; page++) pages.add(page);
    }
    return Array.from(pages).sort((a,b) => a-b);
  }
  function safePrefix(value) {
    return value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\.pdf$/i, "") || "page";
  }
  function canvasBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error("The browser could not encode this image."));
        if (blob.type !== mime) return reject(new Error("This browser does not support the selected image format. Choose JPG or PNG instead."));
        resolve(blob);
      }, mime, quality);
    });
  }
  async function convert() {
    if (state.busy || !state.file || !state.pageCount) return;
    if (!window.pdfjsLib || !window.JSZip) { status("A required library did not load. Connect to the internet and reload this page.", "error"); return; }
    let pages;
    try {
      pages = el("page-mode").value === "all"
        ? Array.from({ length: state.pageCount }, (_, index) => index + 1)
        : parsePages(el("page-ranges").value, state.pageCount);
    } catch (error) { status(error.message, "error"); return; }
    const mime = el("format").value;
    const extension = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
    const dpi = Number(el("resolution").value);
    const quality = Number(el("quality").value) / 100;
    const prefix = safePrefix(el("output-prefix").value);
    state.busy = true; convertButton.disabled = true; el("change-file").disabled = true;
    status(""); progress(0, "Opening PDF…");
    let pdf = null;
    try {
      pdf = await pdfjsLib.getDocument({ data: await state.file.arrayBuffer() }).promise;
      const zip = new JSZip();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { alpha: mime === "image/png" });
      if (!context) throw new Error("Canvas rendering is not available in this browser.");
      for (let i = 0; i < pages.length; i++) {
        const pageNumber = pages[i];
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: dpi / 72 });
        if (viewport.width * viewport.height > 40000000) throw new Error("Page " + pageNumber + " is too large at " + dpi + " DPI. Try a lower resolution.");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: context, viewport }).promise;
        const blob = await canvasBlob(canvas, mime, mime === "image/png" ? undefined : quality);
        zip.file(prefix + "-" + String(pageNumber).padStart(3, "0") + "." + extension, blob);
        page.cleanup();
        progress(Math.round(((i + 1) / pages.length) * 82), "Converting page " + (i + 1) + " of " + pages.length);
        canvas.width = 0; canvas.height = 0;
      }
      progress(88, "Packing image files…");
      const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      link.href = url; link.download = prefix + "-images.zip";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      progress(100, "Done — your images are ready.");
      status("Converted " + pages.length + (pages.length === 1 ? " page" : " pages") + " to " + extension.toUpperCase() + " images. ZIP size: " + formatBytes(zipBlob.size) + ".", "success");
    } catch (error) {
      console.error("PDF to image conversion failed:", error);
      status(error && error.message ? error.message : "Could not convert this PDF.", "error");
      el("progress-wrap").classList.add("d-none");
    } finally {
      if (pdf) await pdf.destroy();
      state.busy = false; convertButton.disabled = false; el("change-file").disabled = false;
    }
  }
  el("choose-file").addEventListener("click", () => input.click());
  el("change-file").addEventListener("click", () => input.click());
  input.addEventListener("change", async event => { await selectFile(event.target.files[0]); input.value = ""; });
  el("page-mode").addEventListener("change", event => el("page-ranges").classList.toggle("d-none", event.target.value !== "selected"));
  el("format").addEventListener("change", updateQuality);
  el("quality").addEventListener("input", () => { updateQuality(); el("preset").value = "custom"; });
  el("resolution").addEventListener("change", () => { el("preset").value = "custom"; });
  el("preset").addEventListener("change", event => setPreset(event.target.value));
  convertButton.addEventListener("click", convert);
  dropZone.addEventListener("click", event => { if (!event.target.closest("button")) input.click(); });
  dropZone.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); } });
  ["dragenter", "dragover"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.remove("is-over"); }));
  dropZone.addEventListener("drop", event => selectFile(event.dataTransfer.files[0]));
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  updateQuality();
})();