(() => {
  "use strict";

  const MAX_FILES = 50;
  const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
  const state = { files: [], busy: false };
  const el = (id) => document.getElementById(id);
  const fileInput = el("file-input");
  const dropZone = el("drop-zone");
  const fileList = el("file-list");
  const mergeButton = el("merge-button");

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024, index = 0;
    while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
    return value.toFixed(value >= 10 ? 1 : 2) + " " + units[index];
  }

  function showStatus(message, type = "") {
    const node = el("status");
    node.textContent = message;
    node.className = "status mt-3" + (type ? " " + type : "");
  }

  function updateProgress(percent, label) {
    el("progress-wrap").classList.remove("d-none");
    el("progress-label").textContent = label;
    el("progress-percent").textContent = percent + "%";
    el("progress-bar").style.width = percent + "%";
    el("progress-wrap").querySelector(".progress").setAttribute("aria-valuenow", String(percent));
  }

  function renderFiles() {
    fileList.replaceChildren();
    state.files.forEach((file, index) => {
      const item = document.createElement("li");
      item.className = "file-row mb-2";
      const number = document.createElement("span");
      number.className = "file-number";
      number.textContent = String(index + 1);
      const meta = document.createElement("div");
      meta.className = "file-meta";
      const name = document.createElement("span");
      name.className = "file-name";
      name.textContent = file.name;
      const size = document.createElement("span");
      size.className = "file-size";
      size.textContent = formatBytes(file.size);
      meta.append(name, size);

      const actions = document.createElement("div");
      actions.className = "file-actions";
      const up = makeAction("↑", "Move up", () => moveFile(index, -1), index === 0 || state.busy);
      const down = makeAction("↓", "Move down", () => moveFile(index, 1), index === state.files.length - 1 || state.busy);
      const remove = makeAction("×", "Remove file", () => removeFile(index), state.busy);
      actions.append(up, down, remove);
      item.append(number, meta, actions);
      fileList.append(item);
    });
    const count = state.files.length;
    const total = state.files.reduce((sum, file) => sum + file.size, 0);
    el("file-summary").textContent = count + (count === 1 ? " file" : " files") + " · " + formatBytes(total);
    el("file-panel").classList.toggle("d-none", count === 0);
    mergeButton.disabled = count < 2 || state.busy;
    el("add-more").disabled = state.busy;
  }

  function makeAction(label, title, action, disabled) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.disabled = disabled;
    button.addEventListener("click", action);
    return button;
  }

  function moveFile(index, offset) {
    const target = index + offset;
    if (target < 0 || target >= state.files.length || state.busy) return;
    [state.files[index], state.files[target]] = [state.files[target], state.files[index]];
    renderFiles();
  }

  function removeFile(index) {
    if (state.busy) return;
    state.files.splice(index, 1);
    renderFiles();
    showStatus("");
  }

  async function addFiles(fileCollection) {
    const incoming = Array.from(fileCollection || []);
    if (!incoming.length) return;
    const accepted = [];
    for (const file of incoming) {
      if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
        showStatus("Skipped “" + file.name + "”: only PDF files are supported.", "error");
        continue;
      }
      const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      const signature = new TextDecoder().decode(header);
      if (!signature.includes("%PDF-")) {
        showStatus("“" + file.name + "” does not appear to be a valid PDF.", "error");
        continue;
      }
      accepted.push(file);
    }
    if (state.files.length + accepted.length > MAX_FILES) {
      showStatus("You can merge up to " + MAX_FILES + " files at a time.", "error");
      return;
    }
    const currentBytes = state.files.reduce((sum, file) => sum + file.size, 0);
    const addedBytes = accepted.reduce((sum, file) => sum + file.size, 0);
    if (currentBytes + addedBytes > MAX_TOTAL_BYTES) {
      showStatus("The combined file size is over the 150 MB limit. Remove some files and try again.", "error");
      return;
    }
    state.files.push(...accepted);
    renderFiles();
    if (accepted.length) showStatus(accepted.length + " PDF file(s) added. Arrange the order before merging.", "success");
  }

  async function mergePdfs() {
    if (state.busy || state.files.length < 2) return;
    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showStatus("The PDF library did not load. Connect to the internet and reload this page.", "error");
      return;
    }
    state.busy = true;
    mergeButton.disabled = true;
    el("add-more").disabled = true;
    showStatus("");
    updateProgress(0, "Reading PDF files…");
    try {
      const merged = await PDFLib.PDFDocument.create();
      for (let i = 0; i < state.files.length; i++) {
        const file = state.files[i];
        updateProgress(Math.round((i / state.files.length) * 85), "Reading " + file.name);
        const bytes = await file.arrayBuffer();
        const source = await PDFLib.PDFDocument.load(bytes);
        const pageIndices = source.getPageIndices();
        const pages = await merged.copyPages(source, pageIndices);
        pages.forEach(page => merged.addPage(page));
      }
      updateProgress(92, "Creating merged PDF…");
      const outputBytes = await merged.save();
      const blob = new Blob([outputBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const rawName = el("output-name").value.trim().replace(/\.pdf$/i, "");
      const safeName = rawName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim() || "merged-document";
      const link = document.createElement("a");
      link.href = url;
      link.download = safeName + ".pdf";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      updateProgress(100, "Done — your merged PDF is ready.");
      showStatus("Successfully merged " + state.files.length + " files into " + safeName + ".pdf", "success");
    } catch (error) {
      console.error("PDF merge failed:", error);
      const message = error && error.message ? error.message : "An unexpected error occurred.";
      showStatus("Could not merge the PDFs. One file may be damaged, password-protected, or unsupported. Details: " + message, "error");
      el("progress-wrap").classList.add("d-none");
    } finally {
      state.busy = false;
      renderFiles();
    }
  }

  el("choose-files").addEventListener("click", () => fileInput.click());
  el("add-more").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async event => {
    await addFiles(event.target.files);
    fileInput.value = "";
  });
  mergeButton.addEventListener("click", mergePdfs);
  dropZone.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    fileInput.click();
  });
  dropZone.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInput.click(); }
  });
  ["dragenter", "dragover"].forEach(type => dropZone.addEventListener(type, event => {
    event.preventDefault(); dropZone.classList.add("is-over");
  }));
  ["dragleave", "drop"].forEach(type => dropZone.addEventListener(type, event => {
    event.preventDefault(); dropZone.classList.remove("is-over");
  }));
  dropZone.addEventListener("drop", event => addFiles(event.dataTransfer.files));
})();