import { SessionStore } from './sessionStore.js';
import { createApp } from './server.js';
import { startFileWatcher } from './fileWatcher.js';
import { config } from './config.js';

const store = new SessionStore(config.ringBufferSize);

startFileWatcher(store);

const server = createApp(store);
server.listen(config.port, () => {
  console.log(`claudeMonitor daemon running on http://localhost:${config.port}`);
});
