/* Shared OCR engine for My Tools document converters.
   Browser-side Tesseract.js; documents remain on the user's device. */
(() => {
  "use strict";
  const workers = new Map();
  async function createWorker(language = "eng", onProgress = () => {}) {
    if (!window.Tesseract || typeof window.Tesseract.createWorker !== "function") {
      throw new Error("OCR library did not load. Check your internet connection and reload.");
    }
    const key = language || "eng";
    if (workers.has(key)) {
      const cached = workers.get(key);
      cached.users++;
      return cached.worker;
    }
    const worker = await window.Tesseract.createWorker(key, 1, {
      logger: message => {
        if (message && typeof message.progress === "number") {
          onProgress(message.progress, message.status || "Recognizing text");
        }
      }
    });
    workers.set(key, { worker, users: 1 });
    return worker;
  }
  async function recognizeCanvas(canvas, worker) {
    if (!canvas || !worker) throw new Error("A rendered page and OCR worker are required.");
    const result = await worker.recognize(canvas);
    const data = result && result.data ? result.data : {};
    return {
      text: (data.text || "").trim(),
      confidence: Number.isFinite(data.confidence) ? data.confidence : null,
      words: (data.words || []).map(word => ({
        text: word.text || "",
        confidence: Number.isFinite(word.confidence) ? word.confidence : null,
        bbox: word.bbox ? {
          x0: word.bbox.x0, y0: word.bbox.y0,
          x1: word.bbox.x1, y1: word.bbox.y1
        } : null
      }))
    };
  }
  async function terminateWorker(language = "eng") {
    const entry = workers.get(language || "eng");
    if (!entry) return;
    entry.users--;
    if (entry.users <= 0) {
      workers.delete(language || "eng");
      await entry.worker.terminate();
    }
  }
  window.MyToolsOCR = Object.freeze({ createWorker, recognizeCanvas, terminateWorker });
})();
