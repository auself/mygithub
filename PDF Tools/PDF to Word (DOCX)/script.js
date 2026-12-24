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


  function getNativeSegments(items, styles, viewport, scale) {
    const output = [];
    const matrix = viewport.transform;
    for (const item of items || []) {
      if (!item.str || !item.str.trim() || !item.transform) continue;
      const m = pdfjsLib.Util.transform(matrix, item.transform);
      const angle = Math.atan2(m[1], m[0]) * 180 / Math.PI;
      if (Math.abs(angle) > 2) continue;
      const fontSizePx = Math.max(5, Math.hypot(m[2], m[3]));
      const style = (styles && styles[item.fontName]) || {};
      const ascent = Number.isFinite(style.ascent) ? style.ascent : 0.8;
      const descent = Number.isFinite(style.descent) ? style.descent : -0.2;
      const heightPx = Math.max((item.height || 0) * scale, fontSizePx * (ascent - descent));
      const family = style.fontFamily || "Arial";
      const fontHints = family + " " + (item.fontName || "");
      output.push({
        text: item.str.replace(/\s+/g, " ").trim(),
        x: m[4] / scale,
        y: (m[5] - fontSizePx * ascent) / scale,
        width: Math.max(2, item.width || (item.str.length * fontSizePx * 0.45 / scale)),
        height: Math.max(4, heightPx / scale),
        fontSize: fontSizePx / scale,
        font: /serif/i.test(family) && !/sans/i.test(family) ? "Times New Roman" :
          /mono/i.test(family) ? "Courier New" : "Arial",
        bold: /bold|black|semibold|demi/i.test(fontHints),
        italics: /italic|oblique/i.test(fontHints),
        source: "native"
      });
    }
    return output;
  }

  function sampleAndMaskText(context, segment, scale) {
    const pad = Math.max(1, Math.round(scale * 0.75));
    const x = Math.max(0, Math.floor(segment.x * scale) - pad);
    const y = Math.max(0, Math.floor(segment.y * scale) - pad);
    const right = Math.min(context.canvas.width, Math.ceil((segment.x + segment.width) * scale) + pad);
    const bottom = Math.min(context.canvas.height, Math.ceil((segment.y + segment.height) * scale) + pad);
    const width = Math.max(1, right - x), height = Math.max(1, bottom - y);
    let pixels;
    try { pixels = context.getImageData(x, y, width, height).data; }
    catch (_) { return { color: "202020", background: "FFFFFF" }; }

    const ring = [[], [], []];
    const foreground = new Map();
    const bgKey = (r, g, b) => [r, g, b];
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const at = (py * width + px) * 4;
        if (pixels[at + 3] < 20) continue;
        const r = pixels[at], g = pixels[at + 1], b = pixels[at + 2];
        const edge = px === 0 || py === 0 || px === width - 1 || py === height - 1;
        if (edge) {
          ring[0].push(r); ring[1].push(g); ring[2].push(b);
        }
      }
    }
    const median = values => {
      if (!values.length) return 255;
      values.sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)];
    };
    const bg = [median(ring[0]), median(ring[1]), median(ring[2])];
    for (let py = pad; py < height - pad; py++) {
      for (let px = pad; px < width - pad; px++) {
        const at = (py * width + px) * 4;
        const r = pixels[at], g = pixels[at + 1], b = pixels[at + 2];
        const distance = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
        if (distance < 48) continue;
        const key = [Math.floor(r / 16), Math.floor(g / 16), Math.floor(b / 16)].join(",");
        foreground.set(key, (foreground.get(key) || 0) + 1);
      }
    }
    let bestKey = "", bestCount = 0;
    for (const [key, count] of foreground) {
      if (count > bestCount) { bestKey = key; bestCount = count; }
    }
    let fg = [32, 32, 32];
    if (bestKey) fg = bestKey.split(",").map(value => Math.min(255, Number(value) * 16 + 8));
    const hex = values => values.map(value => Math.round(value).toString(16).padStart(2, "0")).join("").toUpperCase();
    context.fillStyle = "#" + hex(bg);
    context.fillRect(x, y, width, height);
    return { color: hex(fg), background: hex(bg) };
  }

  function pageHasImages(operatorList) {
    if (!operatorList || !pdfjsLib.OPS) return false;
    const names = [
      "paintImageXObject", "paintInlineImageXObject", "paintImageMaskXObject",
      "paintImageMaskXObjectGroup", "paintImageXObjectRepeat", "paintJpegXObject",
      "paintInlineImageXObjectGroup"
    ];
    const ids = new Set(names.map(name => pdfjsLib.OPS[name]).filter(value => typeof value === "number"));
    return (operatorList.fnArray || []).some(fn => ids.has(fn));
  }

  function overlapRatio(a, b) {
    const left = Math.max(a.x, b.x), top = Math.max(a.y, b.y);
    const right = Math.min(a.x + a.width, b.x + b.width);
    const bottom = Math.min(a.y + a.height, b.y + b.height);
    const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
    return intersection / Math.max(1, a.width * a.height);
  }

  function getOcrSegments(words, scale, nativeSegments) {
    const output = [];
    for (const word of words || []) {
      if (!word.text || !word.bbox || (Number.isFinite(word.confidence) && word.confidence < 42)) continue;
      const segment = {
        text: word.text.trim(),
        x: word.bbox.x0 / scale,
        y: word.bbox.y0 / scale,
        width: (word.bbox.x1 - word.bbox.x0) / scale,
        height: (word.bbox.y1 - word.bbox.y0) / scale,
        fontSize: Math.max(5, (word.bbox.y1 - word.bbox.y0) * 0.78 / scale),
        font: "Arial", bold: false, italics: false, source: "ocr"
      };
      if (!segment.text || segment.width < 1 || segment.height < 2) continue;
      if ((nativeSegments || []).some(native => overlapRatio(segment, native) > 0.28)) continue;
      output.push(segment);
    }
    return output;
  }

  function groupHybridLines(segments) {
    const sorted = (segments || []).slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const segment of sorted) {
      let line = lines.find(candidate => Math.abs(candidate.y - segment.y) <=
        Math.max(2.2, Math.min(candidate.height, segment.height) * 0.42));
      if (!line) {
        line = { y: segment.y, height: segment.height, segments: [] };
        lines.push(line);
      }
      line.y = Math.min(line.y, segment.y);
      line.height = Math.max(line.height, segment.height);
      line.segments.push(segment);
    }
    for (const line of lines) {
      line.segments.sort((a, b) => a.x - b.x);
      const merged = [];
      for (const segment of line.segments) {
        const prior = merged[merged.length - 1];
        const gap = prior ? segment.x - (prior.x + prior.width) : Infinity;
        if (prior && gap < Math.max(3, Math.min(prior.fontSize, segment.fontSize) * 0.48)) {
          prior.text += (gap > 1.2 && !/\s$/.test(prior.text) ? " " : "") + segment.text;
          prior.width = Math.max(prior.width, segment.x + segment.width - prior.x);
          prior.height = Math.max(prior.height, segment.height);
          prior.fontSize = Math.max(prior.fontSize, segment.fontSize);
        } else {
          merged.push(Object.assign({}, segment));
        }
      }
      line.segments = merged;
    }
    return lines.sort((a, b) => a.y - b.y);
  }

  function buildHybridTextFrame(segments, pageWidth, pageHeight) {
    const lines = groupHybridLines(segments);
    if (!lines.length) return new docx.Paragraph({ text: "" });
    const gaps = [];
    for (let i = 1; i < lines.length; i++) {
      const gap = lines[i].y - lines[i - 1].y;
      if (gap >= 5 && gap <= 34) gaps.push(gap);
    }
    gaps.sort((a, b) => a - b);
    const lineSpacing = Math.max(8, Math.min(22, gaps.length ? gaps[Math.floor(gaps.length / 2)] : 12));
    const tabPositions = [];
    lines.forEach(line => line.segments.forEach(segment => {
      if (segment.x > 1 && !tabPositions.some(position => Math.abs(position - segment.x) < 1.5)) {
        tabPositions.push(segment.x);
      }
    }));
    tabPositions.sort((a, b) => a - b);
    const children = [];
    const firstBreaks = Math.max(0, Math.min(80, Math.round(lines[0].y / lineSpacing)));
    if (firstBreaks) children.push(new docx.TextRun({ text: "", break: firstBreaks }));
    lines.forEach((line, lineIndex) => {
      line.segments.forEach(segment => {
        if (segment.x > 1) children.push(new docx.TextRun({ text: "\t" }));
        children.push(new docx.TextRun({
          text: segment.text,
          font: segment.font || "Arial",
          size: Math.round(Math.max(5, Math.min(42, segment.fontSize || 10)) * 2),
          color: segment.color || "202020",
          bold: !!segment.bold,
          italics: !!segment.italics
        }));
      });
      if (lineIndex < lines.length - 1) {
        const delta = lines[lineIndex + 1].y - line.y;
        const breaks = Math.max(1, Math.min(8, Math.round(delta / lineSpacing)));
        children.push(new docx.TextRun({ text: "", break: breaks }));
      }
    });
    return new docx.Paragraph({
      children,
      tabStops: tabPositions.map(position => ({
        type: docx.TabStopType ? docx.TabStopType.LEFT : "left",
        position: Math.max(20, Math.round(position * 20))
      })),
      frame: {
        type: "absolute",
        position: { x: 0, y: 0 },
        width: Math.round(pageWidth * 20),
        height: Math.round(pageHeight * 20),
        anchor: {
          horizontal: docx.FrameAnchorType ? docx.FrameAnchorType.PAGE : "page",
          vertical: docx.FrameAnchorType ? docx.FrameAnchorType.PAGE : "page"
        },
        wrap: docx.FrameWrap ? docx.FrameWrap.NONE : "none"
      },
      spacing: {
        before: 0, after: 0,
        line: Math.round(lineSpacing * 20),
        lineRule: docx.LineRuleType ? docx.LineRuleType.EXACT : "exact"
      },
      wordWrap: false,
      keepLines: true,
      widowControl: false
    });
  }

  async function canvasToJpegBytes(canvas, quality) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality || 0.91));
    if (blob) return new Uint8Array(await blob.arrayBuffer());
    const dataUrl = canvas.toDataURL("image/jpeg", quality || 0.91);
    const binary = atob(dataUrl.split(",")[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function makePageBackground(bytes, pageWidth, pageHeight) {
    const image = new docx.ImageRun({
      type: "jpg",
      data: bytes,
      transformation: {
        width: pageWidth * 96 / 72,
        height: pageHeight * 96 / 72
      },
      floating: {
        horizontalPosition: {
          relative: docx.HorizontalPositionRelativeFrom ? docx.HorizontalPositionRelativeFrom.PAGE : "page",
          offset: 0
        },
        verticalPosition: {
          relative: docx.VerticalPositionRelativeFrom ? docx.VerticalPositionRelativeFrom.PAGE : "page",
          offset: 0
        },
        behindDocument: true,
        allowOverlap: true,
        lockAnchor: true,
        wrap: { type: docx.TextWrappingType ? docx.TextWrappingType.NONE : "none" }
      }
    });
    return new docx.Paragraph({
      children: [image],
      spacing: { before: 0, after: 0 }
    });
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
    const ocrImages = el("ocr-images") ? el("ocr-images").checked : true;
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
      const layoutSections = [];
      const transcript = [];
      let extractedCharacters = 0;
      let embeddedOcrWords = 0;

      for (let i = 0; i < pages.length; i++) {
        const pageNumber = pages[i];
        const page = await pdf.getPage(pageNumber);
        const pageSize = page.getViewport({ scale: 1 });
        const baseScale = mode === "layout" ? 1.65 : mode === "faithful" ? 1.5 : 1.35;
        const scale = Math.min(baseScale, 1800 / Math.max(pageSize.width, pageSize.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: context, viewport }).promise;

        const content = await page.getTextContent({ includeMarkedContent: false });
        const nativeLines = extractLines(content.items);
        const nativeSegments = mode === "layout"
          ? getNativeSegments(content.items, content.styles, viewport, scale)
          : [];
        let pageText = nativeLines.map(line => line.text).join("\n");
        const operatorList = mode === "layout" ? await page.getOperatorList() : null;
        const containsImages = mode === "layout" && pageHasImages(operatorList);
        const needsOcr = pageText.replace(/\s/g, "").length < 5 ||
          (mode === "layout" && ((containsImages && ocrImages) || (page.rotate % 360 !== 0)));
        let recognized = null;
        if (needsOcr) {
          if (!ocrWorker) {
            progress(Math.round((i / pages.length) * 82), "Loading OCR language data…");
            ocrWorker = await MyToolsOCR.createWorker(language, (fraction, label) => {
              const percent = Math.round(((i + Math.max(0, Math.min(1, fraction))) / pages.length) * 82);
              progress(percent, label || "Recognizing text");
            });
          }
          recognized = await MyToolsOCR.recognizeCanvas(canvas, ocrWorker);
          if (pageText.replace(/\s/g, "").length < 5) pageText = recognized.text;
        }

        let layoutLines = nativeLines;
        if (pageText.replace(/\s/g, "").length < 5 && recognized) {
          layoutLines = ocrLines(recognized.words, scale, canvas.height);
          if (!layoutLines.length && pageText) {
            layoutLines = pageText.split(/\r?\n/).filter(Boolean).map((text, index) => ({
              text, x: 0, y: pageSize.height - 18 - index * 14, fontSize: 11, segments: []
            }));
          }
        }
        extractedCharacters += pageText.length;
        transcript.push({ page: pageNumber, text: pageText });

        if (mode === "layout") {
          const ocrSegments = recognized
            ? getOcrSegments(recognized.words, scale, nativeSegments)
            : [];
          embeddedOcrWords += ocrSegments.length;
          if (nativeLines.length && ocrSegments.length) {
            extractedCharacters += ocrSegments.reduce((total, segment) => total + segment.text.length, 0);
          }
          const allSegments = nativeSegments.concat(ocrSegments);
          for (const segment of allSegments) {
            const sampled = sampleAndMaskText(context, segment, scale);
            segment.color = sampled.color;
          }
          const backgroundBytes = await canvasToJpegBytes(canvas, 0.92);
          const textFrame = buildHybridTextFrame(allSegments, pageSize.width, pageSize.height);
          layoutSections.push({
            properties: {
              page: {
                size: { width: Math.round(pageSize.width * 20), height: Math.round(pageSize.height * 20) },
                margin: { top: 0, right: 0, bottom: 0, left: 0 },
                marginHeader: 0, marginFooter: 0
              }
            },
            children: [
              makePageBackground(backgroundBytes, pageSize.width, pageSize.height),
              textFrame
            ]
          });
        } else if (mode === "faithful") {
          const backgroundBytes = await canvasToJpegBytes(canvas, 0.94);
          faithfulSections.push({
            properties: {
              page: {
                size: { width: Math.round(pageSize.width * 20), height: Math.round(pageSize.height * 20) },
                margin: { top: 0, right: 0, bottom: 0, left: 0 }
              }
            },
            children: [new docx.Paragraph({
              spacing: { before: 0, after: 0 },
              children: [new docx.ImageRun({
                type: "jpg",
                data: backgroundBytes,
                transformation: {
                  width: pageSize.width * 96 / 72,
                  height: pageSize.height * 96 / 72
                }
              })]
            })]
          });
        } else {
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
        progress(Math.round(((i + 1) / pages.length) * 82),
          mode === "layout" ? "Rebuilding page design and editable text " + (i + 1) + " of " + pages.length :
          "Processing page " + (i + 1) + " of " + pages.length);
      }

      if (extractedCharacters < 1 && mode !== "faithful" && mode !== "layout") {
        throw new Error("No text could be recognized. Try a clearer scan or another OCR language.");
      }
      progress(88, "Building Word document…");
      let sections;
      if (mode === "layout") {
        sections = layoutSections;
      } else if (mode === "faithful") {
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
        description: mode === "layout"
          ? "Layout-faithful PDF page design with a separately editable text layer and OCR for image text."
          : mode === "faithful"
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
      const summary = mode === "layout"
        ? " Original design, tables, graphics and page backgrounds are preserved. Text is editable in a separate overlay; " +
          (embeddedOcrWords ? embeddedOcrWords + " words were additionally recognized inside images." : "OCR was used where needed.")
        : mode === "faithful"
          ? " Original page appearance is preserved as images; OCR text is included after the pages."
          : " Editable text created with reconstructed line positions and approximate typography. Check complex columns and tables.";
      status("Converted " + pages.length + (pages.length === 1 ? " page" : " pages") +
        ". Recognized " + extractedCharacters.toLocaleString() + " characters." + summary +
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