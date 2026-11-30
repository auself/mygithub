(() => {
  "use strict";
  const MAX_BYTES = 150 * 1024 * 1024;
  const state = { file: null, pageCount: 0, busy: false };
  const el = id => document.getElementById(id);
  const input = el("file-input");
  const dropZone = el("drop-zone");
  const splitButton = el("split-button");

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
  async function selectFile(file) {
    if (!file) return;
    if ((!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") || file.size === 0) {
      status("Please choose a valid, non-empty PDF file.", "error"); return;
    }
    if (file.size > MAX_BYTES) { status("The PDF is larger than the 150 MB limit.", "error"); return; }
    const signature = new TextDecoder().decode(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (!signature.includes("%PDF-")) { status("This file does not appear to contain a valid PDF header.", "error"); return; }
    state.file = file;
    el("file-name").textContent = file.name;
    el("file-details").textContent = formatBytes(file.size);
    el("file-panel").classList.remove("d-none");
    el("progress-wrap").classList.add("d-none");
    status("");
    try {
      if (!window.PDFLib) throw new Error("PDF library unavailable");
      const doc = await PDFLib.PDFDocument.load(await file.arrayBuffer());
      state.pageCount = doc.getPageCount();
      el("file-details").textContent = formatBytes(file.size) + " · " + state.pageCount + (state.pageCount === 1 ? " page" : " pages");
      splitButton.disabled = state.pageCount < 1;
    } catch (error) {
      state.file = null; state.pageCount = 0;
      el("file-panel").classList.add("d-none");
      status("Could not open this PDF. It may be damaged, encrypted, or unsupported.", "error");
    }
  }
  function parseRanges(value, pageCount) {
    const parts = value.split(",").map(part => part.trim());
    if (!parts.length || parts.some(part => !part)) throw new Error("Enter one or more page numbers or ranges.");
    return parts.map(part => {
      const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!match) throw new Error("Use a format such as 1-3, 5, 8-10.");
      const start = Number(match[1]), end = Number(match[2] || match[1]);
      if (start < 1 || end < start || end > pageCount) throw new Error("Page ranges must be between 1 and " + pageCount + " and must be in ascending order.");
      return { start, end };
    });
  }
  function safePrefix(value) {
    return value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\.pdf$/i, "") || "split";
  }
  async function splitPdf() {
    if (state.busy || !state.file || !state.pageCount) return;
    if (!window.PDFLib || !window.JSZip) { status("A required library did not load. Connect to the internet and reload this page.", "error"); return; }
    let ranges;
    const mode = el("split-mode").value;
    try {
      ranges = mode === "pages"
        ? Array.from({ length: state.pageCount }, (_, index) => ({ start: index + 1, end: index + 1 }))
        : parseRanges(el("page-ranges").value, state.pageCount);
    } catch (error) { status(error.message, "error"); return; }
    state.busy = true; splitButton.disabled = true; el("change-file").disabled = true;
    status(""); progress(0, "Opening source PDF…");
    try {
      const source = await PDFLib.PDFDocument.load(await state.file.arrayBuffer());
      const zip = new JSZip();
      const prefix = safePrefix(el("output-prefix").value);
      for (let i = 0; i < ranges.length; i++) {
        const range = ranges[i];
        const output = await PDFLib.PDFDocument.create();
        const indices = Array.from({ length: range.end - range.start + 1 }, (_, offset) => range.start - 1 + offset);
        const pages = await output.copyPages(source, indices);
        pages.forEach(page => output.addPage(page));
        const bytes = await output.save();
        const label = range.start === range.end ? String(range.start).padStart(3, "0") : String(range.start) + "-" + String(range.end);
        zip.file(prefix + "-" + label + ".pdf", bytes);
        progress(Math.round(((i + 1) / ranges.length) * 85), "Preparing PDF " + (i + 1) + " of " + ranges.length);
      }
      progress(92, "Creating ZIP archive…");
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = prefix + "-files.zip";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      progress(100, "Done — your split PDFs are ready.");
      status("Created " + ranges.length + (ranges.length === 1 ? " PDF file" : " PDF files") + " in " + prefix + "-files.zip.", "success");
    } catch (error) {
      console.error("PDF split failed:", error);
      status("Could not split this PDF. It may be damaged, encrypted, or unsupported.", "error");
      el("progress-wrap").classList.add("d-none");
    } finally {
      state.busy = false; splitButton.disabled = !state.file; el("change-file").disabled = false;
    }
  }
  el("choose-file").addEventListener("click", () => input.click());
  el("change-file").addEventListener("click", () => input.click());
  input.addEventListener("change", async event => { await selectFile(event.target.files[0]); input.value = ""; });
  el("split-mode").addEventListener("change", event => {
    el("range-wrap").classList.toggle("d-none", event.target.value !== "ranges");
  });
  splitButton.addEventListener("click", splitPdf);
  dropZone.addEventListener("click", event => { if (!event.target.closest("button")) input.click(); });
  dropZone.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); } });
  ["dragenter", "dragover"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.remove("is-over"); }));
  dropZone.addEventListener("drop", event => selectFile(event.dataTransfer.files[0]));
})();