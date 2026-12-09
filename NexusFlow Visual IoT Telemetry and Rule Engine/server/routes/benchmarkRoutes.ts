import { Router } from 'express';
import {
  getLastBenchmarkReport,
  runIngestionBenchmark,
} from '../services/benchmarkService.ts';

export const benchmarkRoutes = Router();

benchmarkRoutes.get('/last', (_req, res) => {
  res.json({
    ok: true,
    report: getLastBenchmarkReport(),
  });
});

benchmarkRoutes.post('/run', async (req, res, next) => {
  try {
    const report = await runIngestionBenchmark(req.body ?? {});
    res.json({
      ok: true,
      report,
    });
  } catch (err) {
    next(err);
  }
});
