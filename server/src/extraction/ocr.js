import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { storageDir } from '../db.js';

// The English language data ships as an npm package, so OCR works without internet access.
const require = createRequire(import.meta.url);
const languageDir = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');

// Tesseract reads best at about 300 dpi, which is 2,480 pixels across an A4 page.
// Measured on the sample photos, enlarging small images helps and contrast stretching hurts.
const MIN_WIDTH = 2000;
const MAX_WIDTH = 3000;

// Starting a worker loads the language data, so one worker is shared and pages wait their turn.
let workerPromise = null;
let queue = Promise.resolve();

function getWorker() {
  workerPromise ??= createWorker('eng', 1, {
    langPath: languageDir,
    cachePath: join(storageDir, 'ocr-cache'),
    gzip: true,
  })
    .then(async (worker) => {
      // Stops Tesseract from guessing the resolution and logging the guess for every page.
      await worker.setParameters({ user_defined_dpi: '300' });
      return worker;
    })
    .catch((error) => {
      workerPromise = null;
      throw error;
    });
  return workerPromise;
}

async function prepareImage(buffer) {
  const image = sharp(buffer).rotate(); // applies the camera's orientation tag
  const { width } = await image.metadata();
  if (width < MIN_WIDTH) image.resize({ width: MIN_WIDTH });
  if (width > MAX_WIDTH) image.resize({ width: MAX_WIDTH });
  return image.greyscale().png().toBuffer();
}

/**
 * Reads the text of one page image.
 * @returns {Promise<{ text: string, confidence: number }>} confidence is 0-100.
 */
export function recogniseImage(buffer) {
  const job = queue.then(async () => {
    const image = await prepareImage(buffer);
    const worker = await getWorker();
    const { data } = await worker.recognize(image);
    return { text: data.text.trim(), confidence: Math.round(data.confidence) };
  });
  queue = job.catch(() => {});
  return job;
}

export async function stopOcr() {
  if (!workerPromise) return;
  const worker = await workerPromise;
  workerPromise = null;
  await worker.terminate();
}
