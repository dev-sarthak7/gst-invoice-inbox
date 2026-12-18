import { mkdir, readFile, readdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { db } from './db.js';
import { MAX_FILE_BYTES, UploadError, ingestFile } from './extraction/ingest.js';
import { wakeQueue } from './extraction/queue.js';

const POLL_MS = 10_000;
// A file changed more recently than this may still be being copied or scanned into the folder.
const SETTLE_MS = 5_000;

// Two files with the same name must not overwrite each other in "processed" or "rejected".
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

async function takeFile(client, folder, name) {
  const path = join(folder, name);
  const info = await stat(path);
  if (!info.isFile() || Date.now() - info.mtimeMs < SETTLE_MS) return;

  let outcome = 'processed';
  try {
    if (info.size > MAX_FILE_BYTES) throw new UploadError(413, 'The file is larger than 10 MB.');
    await ingestFile({ clientId: client.id, name, buffer: await readFile(path), userId: null });
    console.log(`Watched folder: added ${name} to ${client.name}`);
  } catch (error) {
    if (!(error instanceof UploadError)) throw error;
    outcome = 'rejected';
    console.warn(`Watched folder: rejected ${name} for ${client.name}: ${error.message}`);
  }
  await rename(path, join(folder, outcome, `${stamp()}-${name}`));
}

async function scan(root) {
  for (const client of db.prepare('SELECT id, name, gstin FROM clients').all()) {
    const folder = join(root, client.gstin);
    await mkdir(join(folder, 'processed'), { recursive: true });
    await mkdir(join(folder, 'rejected'), { recursive: true });
    for (const name of await readdir(folder)) {
      if (name.startsWith('.')) continue;
      await takeFile(client, folder, name).catch((error) =>
        console.error(`Watched folder: could not handle ${name}: ${error.message}`),
      );
    }
  }
  wakeQueue();
}

/**
 * Watches one folder per client, named by the client's GSTIN, inside `root`.
 * A file dropped there is added to that client's inbox and moved to "processed";
 * a file that cannot be accepted is moved to "rejected" and the reason is logged.
 * The folder is polled, because file events are unreliable on network drives.
 */
export function startWatching(root) {
  const poll = () => scan(root).catch((error) => console.error(`Watched folder: ${error.message}`));
  poll();
  setInterval(poll, POLL_MS).unref();
  console.log(`Watching ${root} for new documents (one folder per client GSTIN)`);
}
