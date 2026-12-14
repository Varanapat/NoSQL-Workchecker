import cors from 'cors';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { authRouter } from './auth.js';
import { config } from './config.js';
import { publicRouter } from './routes/public.js';
import { publicQueueRouter, taQueueRouter } from './routes/queue.js';
import { taRouter } from './routes/ta.js';

export function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '256kb' }));
  app.use('/api/auth', authRouter);
  app.use('/api/ta/queue', taQueueRouter);
  app.use('/api/ta', taRouter);
  app.use('/api', publicQueueRouter);
  app.use('/api', publicRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // เสิร์ฟหน้าเว็บ (React SPA) จาก STATIC_DIR: ไฟล์ใน /assets แคชได้ยาว, ที่เหลือ (เส้นทางของ React Router) ตอบ index.html
  if (config.staticDir) {
    const dir = resolve(config.staticDir);
    if (!existsSync(join(dir, 'index.html'))) throw new Error(`STATIC_DIR has no index.html: ${dir}`);
    app.use(express.static(dir, { index: false, setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
    app.get(/.*/, (_req, res) => res.setHeader('Cache-Control', 'no-cache').sendFile(join(dir, 'index.html')));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) return res.status(400).json({ error: 'Invalid input', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    if ((err as any)?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}

