import { test } from 'node:test';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';

test('OpenAPI 3 описывает 38 операций и разделяет публичные и защищённые маршруты', async () => {
  const definition = await SwaggerParser.validate('openapi.yaml');
  assert.ok(definition.paths);
  let count = 0;
  for (const [path, methods] of Object.entries(definition.paths)) {
    assert.ok(methods);
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const operation = methods[method];
      if (!operation) continue;
      count++;
      if (['/health', '/auth/login', '/auth/register', '/auth/signup'].includes(path)) {
        assert.deepEqual(operation.security, []);
      } else {
        assert.ok(operation.responses?.['401']);
        assert.deepEqual(operation.security ?? definition.security, [{ bearerAuth: [] }]);
      }
    }
  }
  assert.equal(count, 38);
});
