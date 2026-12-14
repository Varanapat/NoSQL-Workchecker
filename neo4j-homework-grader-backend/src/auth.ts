import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { config } from './config.js';
import { get } from './db.js';
import { allow, isLimited, signToken, verifyPassword, verifyToken } from './util.js';

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const { username, password } = z.object({ username: z.string().min(1), password: z.string().min(1) }).parse(req.body);
  // กัน brute-force: ล้มเหลวได้ 5 ครั้งต่อ 5 นาที ต่อ IP+username
  const key = `login:${req.ip}:${username}`;
  if (isLimited(key, 5, 5 * 60_000)) return res.status(429).json({ error: 'Too many attempts, try again later' });
  const user = get('select * from users where username = ?', username);
  if (!user || !verifyPassword(password, user.password_hash)) {
    allow(key, 5, 5 * 60_000);
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  const token = signToken({ sub: user.username, name: user.name }, config.authSecret, config.tokenTtlSec);
  res.json({ token, user: { username: user.username, name: user.name } });
});

authRouter.get('/me', requireTa, (_req, res) => res.json({ user: res.locals.user }));

export function requireTa(req: Request, res: Response, next: NextFunction) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  const p = m ? verifyToken<{ sub: string; name: string }>(m[1], config.authSecret) : null;
  if (!p) return res.status(401).json({ error: 'TA login required' });
  res.locals.user = { username: p.sub, name: p.name };
  next();
}
