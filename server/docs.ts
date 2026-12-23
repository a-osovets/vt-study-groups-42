import type { Express } from 'express';
import { getAbsoluteFSPath } from 'swagger-ui-dist';
import { fileURLToPath } from 'node:url';

const spec = fileURLToPath(new URL('../openapi.yaml', import.meta.url));
export function documentation(app: Express) {
  app.get('/openapi.yaml', (_req, res) => res.type('application/yaml').sendFile(spec));
  for (const asset of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
    app.get('/docs/' + asset, (_req, res) => res.sendFile(asset, { root: getAbsoluteFSPath() }));
  }
  app.get('/docs/init.js', (_req, res) => res.type('js').send(`
    SwaggerUIBundle({
      dom_id: '#swagger', url: '/openapi.yaml', validatorUrl: null,
      persistAuthorization: false, docExpansion: 'list', displayRequestDuration: true
    });
  `));
  app.get('/docs', (_req, res) => {
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.send(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Соберёмся и решим · API</title><link rel="stylesheet" href="/docs/swagger-ui.css"></head>
      <body><div id="swagger"></div><script src="/docs/swagger-ui-bundle.js"></script>
      <script src="/docs/init.js"></script></body></html>`);
  });
}
