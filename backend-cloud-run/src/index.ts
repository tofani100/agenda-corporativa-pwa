import express from 'express';
import cors from 'cors';
import { aiRouter } from './routes/ai.js';
import { notificationsRouter } from './routes/notifications.js';
import { storageRouter } from './routes/storage.js';

const app = express();
const PORT = Number(process.env.PORT || 8080);

app.use(
  cors({
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Range'],
    exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
  })
);

app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'agenda-pernam-cloud-run',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/ai', aiRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/storage', storageRouter);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Agenda Pernambucanas Cloud Run] Rodando na porta ${PORT}`);
});
