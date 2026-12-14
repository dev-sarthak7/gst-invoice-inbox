import { execFileSync } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

const samplesDir = fileURLToPath(new URL('../samples/', import.meta.url));
const outDir = `${samplesDir}documents/`;
const { invoices } = JSON.parse(readFileSync(`${samplesDir}invoices.json`, 'utf8'));

const money = (paise) => (paise / 100).toFixed(2);
const displayDate = (iso) => iso.split('-').reverse().join('-');

async function writePdf(invoice, path) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const stream = doc.pipe(createWriteStream(path));

  doc.font('Helvetica-Bold').fontSize(16).text(invoice.supplierName);
  doc.font('Helvetica').fontSize(10).text(`GSTIN: ${invoice.supplierGstin}`);
  doc.moveDown().font('Helvetica-Bold').fontSize(13).text('TAX INVOICE', { align: 'center' });
  doc.moveDown().font('Helvetica').fontSize(10);
  doc.text(`Invoice No: ${invoice.invoiceNumber}`);
  doc.text(`Invoice Date: ${displayDate(invoice.invoiceDate)}`);
  doc.text(`Bill To: ${invoice.buyerName}`);
  doc.text(`Buyer GSTIN: ${invoice.buyerGstin}`);
  doc.text(`Place of Supply (State Code): ${invoice.placeOfSupply}`);

  const columns = [50, 260, 310, 350, 420, 470];
  const row = (cells, y) =>
    cells.forEach((cell, i) => doc.text(String(cell), columns[i], y, { lineBreak: false }));

  let y = doc.y + 20;
  doc.font('Helvetica-Bold');
  row(['Description', 'HSN', 'Qty', 'Rate', 'GST%', 'Amount'], y);
  doc.font('Helvetica');
  for (const line of invoice.lines) {
    y += 18;
    row([
      line.description,
      line.hsnCode,
      line.quantity,
      money(line.unitPricePaise),
      line.taxRate,
      money(line.taxablePaise),
    ], y);
  }

  const totals = [
    ['Taxable Value', invoice.taxablePaise],
    ['CGST', invoice.cgstPaise],
    ['SGST', invoice.sgstPaise],
    ['IGST', invoice.igstPaise],
    ['Round Off', invoice.roundOffPaise],
    ['Invoice Total', invoice.totalPaise],
  ];
  y += 30;
  for (const [label, value] of totals) {
    doc.text(label, 350, y, { lineBreak: false });
    doc.text(money(value), 470, y, { lineBreak: false });
    y += 16;
  }

  doc.end();
  await finished(stream);
}

// Turns a clean PDF into something that looks like a phone photo of the page.
async function writePhoto(pdfPath, jpgPath, index) {
  const pagePrefix = jpgPath.replace('.jpg', '-page');
  execFileSync('pdftoppm', ['-png', '-r', '150', '-singlefile', pdfPath, pagePrefix]);

  await sharp(`${pagePrefix}.png`)
    .rotate((index % 5) - 2, { background: '#8a8580' })
    .modulate({ brightness: 0.92 })
    .blur(0.6)
    .jpeg({ quality: 60 })
    .toFile(jpgPath);

  rmSync(`${pagePrefix}.png`);
  rmSync(pdfPath);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

let photos = 0;
for (const [index, invoice] of invoices.entries()) {
  const pdfPath = `${outDir}${invoice.id}.pdf`;
  await writePdf(invoice, pdfPath);
  // Every third invoice is supplied only as a photo, to exercise OCR.
  if (index % 3 === 2) {
    await writePhoto(pdfPath, `${outDir}${invoice.id}.jpg`, index);
    photos++;
  }
}
console.log(`Wrote ${invoices.length - photos} PDFs and ${photos} photos to samples/documents`);
