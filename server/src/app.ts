import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { authenticate } from './auth.js';
import { authenticateRemote, remoteRoutes, remoteScope } from './remote.js';
import { config } from './config.js';
import type { DB } from './db.js';
import { errorHandler, sameOriginOnly } from './http.js';
import { attachRealtime } from './realtime.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { classRoutes } from './routes/classes.js';
import { cardRoutes } from './routes/cards.js';
import { documentRoutes, mediaRoutes } from './routes/documents.js';
import { sessionRoutes } from './routes/sessions.js';
import { gameRoutes, quizRoutes } from './routes/quizzes.js';
import { reportRoutes } from './routes/reports.js';
import { manualRoutes } from './routes/manual.js';
import { pointRoutes } from './routes/points.js';
import { assignmentRoutes, myWorkRoutes, workFileRoutes } from './routes/assignments.js';
import { placementRoutes, questionImageRoutes, questionRoutes } from './routes/questions.js';

export function createApp(db: DB) {
  const app = express();
  const server = createServer(app);
  const realtime = attachRealtime(server, db);

  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://i.ytimg.com'],
          mediaSrc: ["'self'", 'blob:'],
          frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com'],
          fontSrc: ["'self'", 'data:'],
          workerSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          upgradeInsecureRequests: config.secureCookies ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use('/api', sameOriginOnly(config.allowedOrigins));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(authenticate(db));
  app.use(authenticateRemote(db));
  app.use(remoteScope(db));
  const remote = remoteRoutes(db, realtime.remote);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api/admin', adminRoutes(db));
  app.use('/api/classes/:id/cards', cardRoutes(db));
  app.use('/api/classes/:id/points', pointRoutes(db));
  app.use('/api/classes', classRoutes(db));
  app.use('/api/documents/:docId/placements', placementRoutes(db));
  app.use('/api/documents', documentRoutes(db));
  app.use('/api/questions', questionRoutes(db));
  app.use('/api/question-images', questionImageRoutes());
  app.use('/api/media', mediaRoutes(db));
  app.use('/api/assignments', assignmentRoutes(db, realtime.work));
  app.use('/api/my', myWorkRoutes(db, realtime.work));
  app.use('/api/work/files', workFileRoutes(db));
  app.use('/api/quizzes', quizRoutes(db, realtime.games));
  app.use('/api/games', gameRoutes(db, realtime.games));
  app.use('/api/reports', reportRoutes(db));
  app.use('/api/manual', manualRoutes(db));
  app.use('/api/remote', remote.phone);
  app.use('/api/sessions/:id/remote', remote.teacher);
  app.use('/api/sessions', sessionRoutes(db, { ended: (id) => realtime.sessionEnded(id) }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // In production the API server also serves the built web client.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return { app, server, realtime };
}
