import express from 'express';
import { errorHandler } from './middleware/errorHandler.ts';
import { createRateLimiter } from './middleware/rateLimiter.ts';
import { alertRoutes } from './routes/alertRoutes.ts';
import { benchmarkRoutes } from './routes/benchmarkRoutes.ts';
import { deviceRoutes } from './routes/deviceRoutes.ts';
import { generatorRoutes } from './routes/generatorRoutes.ts';
import { healthRoutes } from './routes/healthRoutes.ts';
import { pipelineRoutes } from './routes/pipelineRoutes.ts';
import { telemetryRoutes } from './routes/telemetryRoutes.ts';

export function createApiApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createRateLimiter({ windowMs: 60_000, maxRequests: 10_000 }));

  app.use('/api', healthRoutes);
  app.use('/api/telemetry', telemetryRoutes);
  app.use('/api/pipelines', pipelineRoutes);
  app.use('/api/alerts', alertRoutes);
  app.use('/api/devices', deviceRoutes);
  app.use('/api/generator', generatorRoutes);
  app.use('/api/benchmark', benchmarkRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      ok: false,
      error: 'API route not found.',
    });
  });

  app.use(errorHandler);
  return app;
}
