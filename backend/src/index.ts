import express from 'express';
import cors from 'cors';
import { getDb } from './db/database.js';
import { apiRouter } from './routes/api.js';

export function createApp() {
  // Initialize SQLite schema & seed data on boot
  getDb();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', apiRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

const isMainModule =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMainModule) {
  const port = Number(process.env.PORT) || 4000;
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`RepairSaathi API listening on http://0.0.0.0:${port}`);
  });
}
