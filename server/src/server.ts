import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[autocart] server listening on http://localhost:${env.port}`);
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[autocart] port ${env.port} is already in use`);
  } else {
    console.error('[autocart] failed to start:', err);
  }
  process.exit(1);
});
