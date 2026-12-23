import type { Express } from 'express';
import { Counter, Gauge, Histogram, Registry } from 'prom-client';

export function monitor(app: Express) {
  const registry = new Registry();
  const registers = [registry];
  const count = new Counter({
    name: 'study_http_requests_total', help: 'Completed API requests',
    labelNames: ['method', 'route', 'status'], registers,
  });
  const latency = new Histogram({
    name: 'study_http_request_duration_seconds', help: 'API latency in seconds',
    labelNames: ['method', 'route'], buckets: [.005, .01, .025, .05, .1, .25, .5, 1, 2, 5], registers,
  });
  const pending = new Gauge({ name: 'study_http_in_flight', help: 'Active API requests', registers });
  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', registry.contentType).send(await registry.metrics());
  });
  app.use('/api', (req, res, next) => {
    const stop = latency.startTimer();
    pending.inc();
    res.once('close', () => {
      pending.dec();
      // Route patterns are bounded. Never expose a raw URL, search text, token or record id.
      const pattern = req.route?.path;
      const route = Array.isArray(pattern) ? pattern[0] : pattern || 'unmatched';
      const method = ['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS'].includes(req.method) ? req.method : 'OTHER';
      stop({ route, method });
      count.inc({ route, method, status: res.writableFinished ? String(res.statusCode) : 'aborted' });
    });
    next();
  });
}
