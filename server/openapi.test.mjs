import { test } from 'node:test';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';

test('OpenAPI 3 описывает 38 операций и разделяет публичные и защищённые маршруты', async () => {
  const definition = await SwaggerParser.validate('openapi.yaml');
  assert.equal(Object.values(definition.paths).flatMap(path => Object.keys(path)).length, 38);
  for (const [path, methods] of Object.entries(definition.paths)) {
    for (const operation of Object.values(methods)) {
      if (['/health', '/auth/login', '/auth/register', '/auth/signup'].includes(path)) {
        assert.deepEqual(operation.security, []);
      } else {
        assert.ok(operation.responses['401']);
        assert.deepEqual(operation.security ?? definition.security, [{ bearerAuth: [] }]);
      }
    }
  }
});
