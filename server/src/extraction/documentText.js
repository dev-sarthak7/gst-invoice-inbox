import { getDocumentProxy, extractText, renderPageAsImage } from 'unpdf';
import { recogniseImage } from './ocr.js';

// A PDF with fewer characters than this has no usable text layer and is treated as a scan.
const MIN_TEXT_LENGTH = 40;
// Longer scanned PDFs are almost never a single purchase invoice.
const MAX_SCANNED_PAGES = 5;
// 2.5 times the PDF's 72 dpi gives 180 dpi images, which the OCR step enlarges if needed.
const RENDER_SCALE = 2.5;

/** Throws if the buffer is not a PDF that can be opened. */
export async function openPdf(buffer) {
  return getDocumentProxy(new Uint8Array(buffer));
}

async function readScannedPdf(buffer, pageCount) {
  if (pageCount > MAX_SCANNED_PAGES) {
    throw new Error(`Scanned PDF has ${pageCount} pages; the limit is ${MAX_SCANNED_PAGES}.`);
  }
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    // unpdf empties the array it is given, so each page gets its own copy.
    const image = await renderPageAsImage(new Uint8Array(buffer), pageNumber, {
      canvasImport: () => import('@napi-rs/canvas'),
      scale: RENDER_SCALE,
    });
    pages.push(await recogniseImage(Buffer.from(image)));
  }
  return {
    text: pages.map((page) => page.text).join('\n\n'),
    source: 'ocr',
    // The page that was hardest to read decides how much the whole document can be trusted.
    ocrConfidence: Math.min(...pages.map((page) => page.confidence)),
  };
}

/**
 * Reads the text of an uploaded document.
 * Text PDFs are parsed directly; scanned PDFs and images go through OCR.
 * @returns {Promise<{ text: string, source: 'pdf_text' | 'ocr', ocrConfidence: number | null }>}
 */
export async function readDocumentText(buffer, mimeType) {
  if (mimeType !== 'application/pdf') {
    const { text, confidence } = await recogniseImage(buffer);
    return { text, source: 'ocr', ocrConfidence: confidence };
  }

  const pdf = await openPdf(buffer);
  const { text } = await extractText(pdf, { mergePages: true });
  if (text.replace(/\s/g, '').length >= MIN_TEXT_LENGTH) {
    return { text, source: 'pdf_text', ocrConfidence: null };
  }
  return readScannedPdf(buffer, pdf.numPages);
}
