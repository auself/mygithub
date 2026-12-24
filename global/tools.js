/* Central registry: add tools here to make them discoverable in the tools collection.
   status: "available" displays a tool; "planned" keeps it out of the live catalogue. */
window.TOOL_CATEGORIES = [
  { id: "pdf", name: "PDF Tools", description: "Work with PDF documents.", icon: "file-pdf", color: "pdf" },
  { id: "image", name: "Image Tools", description: "Resize, crop and convert images.", icon: "image", color: "image" },
  { id: "calculators", name: "Calculators", description: "Quick everyday calculations.", icon: "calculator", color: "calculator" },
  { id: "converters", name: "Converters", description: "Convert units and file formats.", icon: "refresh-cw", color: "converters" }
];

window.TOOLS = [
  {
    id: "pdf-merger",
    name: "PDF Merger",
    category: "pdf",
    description: "Combine multiple PDF files into one document.",
    keywords: ["merge", "combine", "join", "append", "documents"],
    icon: "file-plus-2",
    path: "PDF Tools/PDF Merger/index.html",
    status: "available"
  },
  {
    id: "pdf-splitter",
    name: "PDF Splitter",
    category: "pdf",
    description: "Split a PDF into individual pages or extract selected page ranges.",
    keywords: ["split", "extract", "pages", "separate", "range"],
    icon: "file-minus",
    path: "PDF Tools/PDF Splitter/index.html",
    status: "available"
  },
  {
    id: "pdf-to-image",
    name: "PDF to Image Converter",
    category: "pdf",
    description: "Convert PDF pages to PNG, JPG or WebP images with adjustable quality and resolution.",
    keywords: ["pdf", "image", "png", "jpg", "jpeg", "webp", "convert", "export", "compression", "dpi"],
    icon: "images",
    path: "PDF Tools/PDF to Image Converter/index.html",
    status: "available"
  },
  {
    id: "pdf-to-word",
    name: "PDF to Word (DOCX)",
    category: "pdf",
    description: "Convert digital or scanned PDFs to Word with shared OCR and an option to preserve original page appearance.",
    keywords: ["pdf", "word", "docx", "microsoft word", "convert", "document", "text extraction", "ocr", "scanned pdf", "layout preservation", "tesseract"],
    icon: "file-ms-word",
    path: "PDF Tools/PDF to Word (DOCX)/index.html",
    status: "available"
  },
  {
    id: "image-to-pdf-ocr",
    name: "Image to PDF (OCR)",
    category: "image",
    description: "Convert image collections into PDFs or reconstruct clean, printable documents with AI-powered OCR.",
    keywords: ["image", "photo", "scan", "pdf", "ocr", "ai", "document", "printable", "jpg", "png", "webp", "reconstruct"],
    icon: "file-image",
    path: "Image Tools/Image to PDF (OCR)/index.html",
    status: "available"
  }
];
