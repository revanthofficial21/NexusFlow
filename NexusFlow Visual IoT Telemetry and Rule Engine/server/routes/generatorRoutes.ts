import { Router } from 'express';
import { sensorGeneratorService } from '../services/sensorGeneratorService.ts';

export const generatorRoutes = Router();

generatorRoutes.get('/status', (_req, res) => {
  res.json({
    ok: true,
    generator: sensorGeneratorService.getStatus(),
  });
});

generatorRoutes.post('/start', (req, res) => {
  const status = sensorGeneratorService.start(req.body ?? {});
  res.json({
    ok: true,
    generator: status,
  });
});

generatorRoutes.post('/stop', (_req, res) => {
  const status = sensorGeneratorService.stop();
  res.json({
    ok: true,
    generator: status,
  });
});
