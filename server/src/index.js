import { createApp } from './app.js';
import { db } from './db.js';
import { MODEL_LABEL, configurationProblem } from './extraction/fields.js';
import { startQueue } from './extraction/queue.js';
import { startWatching } from './watch.js';

const PORT = process.env.PORT || 4000;
// Listens on this computer only unless HOST says otherwise, for example 0.0.0.0 for the office network.
const HOST = process.env.HOST || '127.0.0.1';

if (configurationProblem()) console.warn(configurationProblem());
else console.log(`Documents are read with ${MODEL_LABEL}`);
if (db.prepare('SELECT count(*) FROM users').pluck().get() === 0) {
  console.warn('There are no users yet. Run "npm run setup" for the sample data, or "npm run add-user" to create an administrator.');
}

createApp().listen(PORT, HOST, () => {
  console.log(`GST Invoice Inbox is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  startQueue();
  if (process.env.WATCH_DIR) startWatching(process.env.WATCH_DIR);
});
