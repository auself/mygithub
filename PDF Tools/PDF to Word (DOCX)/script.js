(() => {
  "use strict";
  const MAX_BYTES = 100 * 1024 * 1024;
  const MAX_PAGES = 200;
  const state = { file: null, pageCount: 0, busy: false };
  const el = id => document.getElementById(id);
  const input = el("file-input");
  const dropZone = el("drop-zone");
  const convertButton = el("convert-button");

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024, index = 0;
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
  function safeFilename(value) {
    return value.trim().replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").slice(0, 100) || "converted-document";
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
    return Array.from(pages).sort((a, b) => a - b);
  }
  async function selectFile(file) {
    if (!file) return;
    if ((!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") || file.size === 0) {
      status("Please choose a valid, non-empty PDF file.", "error"); return;
    }
    if (file.size > MAX_BYTES) { status("The PDF is larger than the 100 MB limit.", "error"); return; }
    try {
      const header = new TextDecoder().decode(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
      if (!header.includes("%PDF-")) { status("This file does not appear to contain a valid PDF header.", "error"); return; }
      if (!window.pdfjsLib) throw new Error("PDF.js did not load. Connect to the internet and reload this page.");
      const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const count = pdf.numPages;
      await pdf.destroy();
      if (count > MAX_PAGES) { status("This tool supports up to " + MAX_PAGES + " pages per conversion. Split the PDF first.", "error"); return; }
      state.file = file;
      state.pageCount = count;
      el("file-name").textContent = file.name;
      el("file-details").textContent = formatBytes(file.size) + " · " + count + (count === 1 ? " page" : " pages");
      el("output-name").value = safeFilename(file.name);
      el("file-panel").classList.remove("d-none");
      el("progress-wrap").classList.add("d-none");
      status("");
    } catch (error) {
      console.error("PDF load failed:", error);
      state.file = null; state.pageCount = 0;
      status(error && error.name === "PasswordException"
        ? "This PDF is password-protected. Remove its password before converting."
        : (error.message || "Could not open this PDF. It may be damaged or unsupported."), "error");
    }
  }

  function extractLines(items) {
    const positioned = items.filter(item => item.str && item.str.trim()).map(item => ({
      text: item.str.trim(), x: item.transform ? item.transform[4] : 0,
      y: item.transform ? item.transform[5] : 0,
      fontSize: item.transform ? Math.max(5, Math.abs(item.transform[3]) || Math.abs(item.transform[0]) || 10) : 10,
      width: item.width || Math.max(3, item.str.length * 4)
    })).sort((a, b) => Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x);
    const lines = [];
    for (const item of positioned) {
      let line = lines.find(candidate => Math.abs(candidate.y - item.y) <= Math.max(2, item.fontSize * 0.22));
      if (!line) { line = { y: item.y, items: [] }; lines.push(line); }
      line.items.push(item);
    }
    return lines.map(line => {
      line.items.sort((a, b) => a.x - b.x);
      const segments = [];
      let current = null;
      for (const item of line.items) {
        const gap = current ? item.x - (current.x + current.width) : 0;
        if (!current || gap > Math.max(10, item.fontSize * 1.7)) {
          current = { text: item.text, x: item.x, width: item.width, fontSize: item.fontSize };
          segments.push(current);
        } else {
          if (gap > Math.max(1.5, item.fontSize * 0.16) && !/\\s$/.test(current.text)) current.text += " ";
          current.text += item.text;
          current.width = Math.max(current.width, item.x + item.width - current.x);
          current.fontSize = Math.max(current.fontSize, item.fontSize);
        }
      }
      const first = segments[0];
      return {
        text: segments.map(segment => segment.text).join(" ").replace(/\\s+/g, " ").trim(),
        x: first ? first.x : 0, y: line.y,
        fontSize: line.items.reduce((sum, item) => sum + item.fontSize, 0) / Math.max(1, line.items.length),
        segments
      };
    }).filter(line => line.text).sort((a, b) => b.y - a.y);
  }

  function ocrLines(words, scale, canvasHeight) {
    const positioned = (words || []).filter(word => word.text && word.bbox).map(word => ({
      text: word.text, x: word.bbox.x0 / scale,
      y: (canvasHeight - (word.bbox.y0 + word.bbox.y1) / 2) / scale,
      width: (word.bbox.x1 - word.bbox.x0) / scale,
      fontSize: Math.max(6, (word.bbox.y1 - word.bbox.y0) * 0.78 / scale)
    })).sort((a, b) => Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x);
    const lines = [];
    for (const word of positioned) {
      let line = lines.find(candidate => Math.abs(candidate.y - word.y) <= Math.max(2.5, word.fontSize * 0.35));
      if (!line) { line = { y: word.y, words: [] }; lines.push(line); }
      line.words.push(word);
    }
    return lines.map(line => {
      line.words.sort((a, b) => a.x - b.x);
      const segments = [];
      let current = null;
      for (const word of line.words) {
        const gap = current ? word.x - (current.x + current.width) : 0;
        if (!current || gap > Math.max(10, word.fontSize * 1.8)) {
          current = { text: word.text, x: word.x, width: word.width, fontSize: word.fontSize };
          segments.push(current);
        } else {
          current.text += " " + word.text;
          current.width = Math.max(current.width, word.x + word.width - current.x);
        }
      }
      const first = segments[0];
      return { text: segments.map(segment => segment.text).join(" ").trim(),
        x: first ? first.x : 0, y: line.y,
        fontSize: line.words.reduce((sum, word) => sum + word.fontSize, 0) / Math.max(1, line.words.length),
        segments };
    }).filter(line => line.text.trim()).sort((a, b) => a.y - b.y);
  }

  function makeLayoutChildren(lines, pageHeight, pageWidth) {
    const ordered = lines.slice().sort((a, b) => b.y - a.y);
    const children = [];
    let index = 0, previousBottom = 0;
    while (index < ordered.length) {
      const first = ordered[index];
      const tableRows = [first];
      let next = index + 1;
      while (next < ordered.length) {
        const candidate = ordered[next];
        const prior = tableRows[tableRows.length - 1];
        const gap = prior.y - candidate.y;
        const font = Math.max(prior.fontSize || 10, candidate.fontSize || 10);
        if (!candidate.segments || candidate.segments.length < 2 || gap > font * 2.8) break;
        const starts = candidate.segments.map(cell => cell.x);
        const priorStarts = prior.segments ? prior.segments.map(cell => cell.x) : [];
        const aligned = starts.some(x => priorStarts.some(px => Math.abs(px - x) < 16));
        if (!aligned || !prior.segments || prior.segments.length < 2) break;
        tableRows.push(candidate);
        next++;
      }

      if (tableRows.length >= 2) {
        const anchors = [];
        tableRows.forEach(row => row.segments.forEach(segment => {
          if (!anchors.some(x => Math.abs(x - segment.x) < 16)) anchors.push(segment.x);
        }));
        anchors.sort((a, b) => a - b);
        if (anchors.length >= 2 && anchors.length <= 12) {
          const top = pageHeight - first.y - (first.fontSize || 10);
          const spacer = Math.max(0, top - previousBottom);
          if (spacer > 1) children.push(new docx.Paragraph({ text: "", spacing: { before: Math.round(spacer * 20), after: 0 } }));
          const rows = tableRows.map(row => {
            const cells = anchors.map(() => "");
            row.segments.forEach(segment => {
              let best = 0, distance = Infinity;
              anchors.forEach((anchor, cellIndex) => {
                const d = Math.abs(anchor - segment.x);
                if (d < distance) { distance = d; best = cellIndex; }
              });
              cells[best] = cells[best] ? cells[best] + " " + segment.text : segment.text;
            });
            return new docx.TableRow({
              children: cells.map((text, cellIndex) => new docx.TableCell({
                width: { size: Math.max(400, Math.round(((anchors[cellIndex + 1] || pageWidth) - anchors[cellIndex]) * 20)), type: docx.WidthType.DXA },
                margins: { top: 45, bottom: 45, left: 70, right: 70 },
                children: [new docx.Paragraph({
                  children: [new docx.TextRun({ text, size: Math.round(Math.max(7, Math.min(30, row.fontSize || 10)) * 2) })],
                  spacing: { before: 0, after: 0 }
                })]
              }))
            });
          });
          const widths = anchors.map((anchor, cellIndex) =>
            Math.max(400, Math.round(((anchors[cellIndex + 1] || pageWidth) - anchor) * 20)));
          children.push(new docx.Table({
            rows,
            width: { size: widths.reduce((sum, value) => sum + value, 0), type: docx.WidthType.DXA },
            columnWidths: widths,
            indent: { size: Math.max(0, Math.round(anchors[0] * 20)), type: docx.WidthType.DXA },
            borders: {
              top: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" },
              bottom: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" },
              left: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" },
              right: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" },
              insideHorizontal: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" },
              insideVertical: { style: docx.BorderStyle.SINGLE, size: 1, color: "D0D0D0" }
            }
          }));
          const last = tableRows[tableRows.length - 1];
          previousBottom = pageHeight - last.y + (last.fontSize || 10);
          index += tableRows.length;
          continue;
        }
      }

      const size = Math.max(7, Math.min(36, first.fontSize || 11));
      const top = pageHeight - first.y - size;
      const gap = Math.max(0, top - previousBottom);
      children.push(new docx.Paragraph({
        children: [new docx.TextRun({ text: first.text, size: Math.round(size * 2) })],
        indent: { left: Math.max(0, Math.round((first.x || 0) * 20)) },
        spacing: { before: Math.round(gap * 20), after: 0, line: 240 }
      }));
      previousBottom = top + size;
      index++;
    }
    return children;
  }

  async function convert() {
    if (state.busy || !state.file || !state.pageCount) return;
    if (!window.pdfjsLib || !window.docx || !window.MyToolsOCR || !window.Tesseract) {
      status("A required library did not load. Connect to the internet and reload this page.", "error"); return;
    }
    let pages;
    try {
      pages = el("page-mode").value === "all"
        ? Array.from({ length: state.pageCount }, (_, index) => index + 1)
        : parsePages(el("page-ranges").value, state.pageCount);
    } catch (error) { status(error.message, "error"); return; }

    const mode = el("output-mode").value;
    const language = el("ocr-language").value || "eng";
    state.busy = true;
    convertButton.disabled = true;
    el("change-file").disabled = true;
    status("");
    progress(0, "Opening PDF…");
    let pdf = null, ocrWorker = null;
    try {
      pdf = await pdfjsLib.getDocument({ data: await state.file.arrayBuffer() }).promise;
      const editableSections = [];
      const faithfulSections = [];
      const transcript = [];
      let extractedCharacters = 0;
      for (let i = 0; i < pages.length; i++) {
        const pageNumber = pages[i];
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: mode === "faithful" ? 1.5 : 1.35 });
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { alpha: false });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: context, viewport }).promise;

        const content = await page.getTextContent({ includeMarkedContent: false });
        const nativeLines = extractLines(content.items);
        let layoutLines = nativeLines;
        let pageText = nativeLines.map(line => line.text).join("\n");
        if (pageText.replace(/\s/g, "").length < 5) {
          if (!ocrWorker) {
            progress(Math.round((i / pages.length) * 82), "Loading OCR language data…");
            ocrWorker = await MyToolsOCR.createWorker(language, (fraction, label) => {
              const percent = Math.round(((i + Math.max(0, Math.min(1, fraction))) / pages.length) * 82);
              progress(percent, label || "Recognizing text");
            });
          }
          const recognized = await MyToolsOCR.recognizeCanvas(canvas, ocrWorker);
          pageText = recognized.text;
          layoutLines = ocrLines(recognized.words, mode === "faithful" ? 1.5 : 1.35, canvas.height);
          if (!layoutLines.length && pageText) {
            layoutLines = pageText.split(/\r?\n/).filter(Boolean).map((text, index) => ({ text, x: 0, y: page.getViewport({ scale: 1 }).height - 18 - index * 14, fontSize: 11 }));
          }
        }
        extractedCharacters += pageText.length;
        transcript.push({ page: pageNumber, text: pageText });

        if (mode === "faithful") {
          const dataUrl = canvas.toDataURL("image/png");
          const base64 = dataUrl.split(",")[1];
          const binary = atob(base64);
          const bytes = new Uint8Array(binary.length);
          for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
          const pageWidthPoints = viewport.width / 1.5;
          const pageHeightPoints = viewport.height / 1.5;
          const imageWidth = Math.round(pageWidthPoints * 4 / 3);
          const imageHeight = Math.round(pageHeightPoints * 4 / 3);
          faithfulSections.push({
            properties: {
              page: {
                size: { width: Math.round(pageWidthPoints * 20), height: Math.round(pageHeightPoints * 20) },
                margin: { top: 0, right: 0, bottom: 0, left: 0 }
              }
            },
            children: [new docx.Paragraph({
              spacing: { before: 0, after: 0, line: 240 },
              children: [new docx.ImageRun({
                data: bytes,
                transformation: { width: imageWidth, height: imageHeight }
              })]
            })]
          });
        } else {
          const pageSize = page.getViewport({ scale: 1 });
          editableSections.push({
            properties: {
              page: {
                size: { width: Math.round(pageSize.width * 20), height: Math.round(pageSize.height * 20) },
                margin: { top: 0, right: 0, bottom: 0, left: 0 }
              }
            },
            children: makeLayoutChildren(layoutLines, pageSize.height, pageSize.width)
          });
        }
        page.cleanup();
        canvas.width = 1; canvas.height = 1;
        progress(Math.round(((i + 1) / pages.length) * 82), "Processing page " + (i + 1) + " of " + pages.length);
      }

      if (extractedCharacters < 1 && mode !== "faithful") {
        throw new Error("No text could be recognized. Try a clearer scan or another OCR language.");
      }
      progress(88, "Building Word document…");
      let sections;
      if (mode === "faithful") {
        const transcriptParagraphs = [
          new docx.Paragraph({ text: "Recognized text (OCR)", heading: docx.HeadingLevel.HEADING_1 })
        ];
        for (const item of transcript) {
          transcriptParagraphs.push(new docx.Paragraph({
            text: "Page " + item.page,
            heading: docx.HeadingLevel.HEADING_2
          }));
          for (const line of item.text.split(/\r?\n/).map(value => value.trim()).filter(Boolean)) {
            transcriptParagraphs.push(new docx.Paragraph({
              children: [new docx.TextRun({ text: line, size: 20 })],
              spacing: { after: 70 }
            }));
          }
        }
        sections = faithfulSections.concat([{ properties: {}, children: transcriptParagraphs }]);
      } else {
        sections = editableSections;
      }
      const wordDocument = new docx.Document({
        creator: "My Tools",
        title: safeFilename(el("output-name").value),
        description: mode === "faithful"
          ? "Original PDF page images with OCR text transcript."
          : "Editable text with reconstructed page positions and typography.",
        sections
      });
      const blob = await docx.Packer.toBlob(wordDocument);
      progress(96, "Preparing download…");
      const url = URL.createObjectURL(blob);
      const link = documentCreateLink(url, safeFilename(el("output-name").value) + ".docx");
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      progress(100, "Done — your Word document is ready.");
      status("Converted " + pages.length + (pages.length === 1 ? " page" : " pages") +
        ". Recognized " + extractedCharacters.toLocaleString() + " characters. " +
        (mode === "faithful" ? "Original page appearance preserved as images; OCR text is included after the pages." : "Editable text created with reconstructed line positions and approximate typography. Check complex columns and tables.") +
        " Downloaded " + safeFilename(el("output-name").value) + ".docx.", "success");
    } catch (error) {
      console.error("PDF to Word conversion failed:", error);
      status(error && error.message ? error.message : "Could not convert this PDF.", "error");
      el("progress-wrap").classList.add("d-none");
    } finally {
      if (ocrWorker) {
        try { await MyToolsOCR.terminateWorker(language); } catch (workerError) { console.warn(workerError); }
      }
      if (pdf) await pdf.destroy();
      state.busy = false;
      convertButton.disabled = false;
      el("change-file").disabled = false;
    }
  }
  function documentCreateLink(url, filename) {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    return link;
  }

  el("choose-file").addEventListener("click", () => input.click());
  el("change-file").addEventListener("click", () => input.click());
  input.addEventListener("change", async event => { await selectFile(event.target.files[0]); input.value = ""; });
  el("page-mode").addEventListener("change", event => el("range-wrap").classList.toggle("d-none", event.target.value !== "selected"));
  convertButton.addEventListener("click", convert);
  dropZone.addEventListener("click", event => { if (!event.target.closest("button")) input.click(); });
  dropZone.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); } });
  ["dragenter", "dragover"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach(type => dropZone.addEventListener(type, event => { event.preventDefault(); dropZone.classList.remove("is-over"); }));
  dropZone.addEventListener("drop", event => selectFile(event.dataTransfer.files[0]));
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
})();