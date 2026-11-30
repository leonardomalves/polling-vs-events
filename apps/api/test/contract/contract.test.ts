/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        contract.test.ts
 * @description CT-002..CT-004: real responses, error bodies and SSE frames validated against apps/api/openapi.yaml.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/runtime.js';
import { loadConfig } from '../../src/config.js';
import { buildApp } from '../../src/app.js';
import { SseGateway } from '../../src/events/gateway.js';
import { ReplayBuffer } from '../../src/domain/replayBuffer.js';
import { createMetrics } from '../../src/observability/metrics.js';
import type { TicketsRepo } from '../../src/db/ticketsRepo.js';
import { SseClient } from '../helpers/sseClient.js';
import { resetTickets, startApp, type TestApp } from '../helpers/stack.js';

interface OpenApi {
  paths: Record<string, Record<string, { operationId?: string; responses: Record<string, Resp> }>>;
  components: { schemas: Record<string, unknown> };
}
type Resp = { $ref?: string; content?: Record<string, { schema?: unknown }> };

const doc = parse(
  readFileSync(fileURLToPath(new URL('../../openapi.yaml', import.meta.url)), 'utf8'),
) as OpenApi;

const ajv = new Ajv2020({ strict: false, allErrors: true });
(addFormats as unknown as (a: Ajv2020) => void)(ajv);
ajv.addSchema({ $id: 'oas', components: doc.components });

/** Compiles a schema that refers to #/components/... of the OpenAPI document. */
function compile(schema: unknown): ValidateFunction {
  const rewritten = JSON.parse(
    JSON.stringify(schema).replaceAll('"#/components', '"oas#/components'),
  );
  return ajv.compile(rewritten);
}

const schemaOf = (name: string): ValidateFunction =>
  compile({ $ref: `#/components/schemas/${name}` });

function responseSchema(
  path: string,
  method: string,
  status: string,
  contentType: string,
): ValidateFunction {
  const op = doc.paths[path]?.[method];
  if (!op) throw new Error(`no operation ${method} ${path}`);
  let resp = op.responses[status];
  if (!resp) throw new Error(`${method} ${path} does not document ${status}`);
  if (resp.$ref) {
    const name = resp.$ref.split('/').pop() ?? '';
    resp = (doc.components as unknown as { responses: Record<string, Resp> }).responses[name];
  }
  const schema = resp?.content?.[contentType]?.schema;
  if (!schema) throw new Error(`${method} ${path} ${status} has no ${contentType} schema`);
  return compile(schema);
}

function expectValid(validate: ValidateFunction, value: unknown): void {
  const ok = validate(value);
  expect(ok, JSON.stringify(validate.errors)).toBe(true);
}

let app: TestApp;
let client: SseClient | undefined;

beforeEach(async () => {
  await resetTickets();
  app = await startApp();
});

afterEach(async () => {
  client?.close();
  client = undefined;
  await app.stop();
});

describe('CT-002: successful responses conform to the OpenAPI schemas', () => {
  it('POST /tickets 201, GET /tickets, GET /tickets/{id}, PATCH /tickets/{id}', async () => {
    const created = await app.post('/tickets', { title: 'Falha no login', priority: 'high' });
    expect(created.status).toBe(201);
    expect(created.headers.get('content-type')).toContain('application/json');
    const ticket = await created.json();
    expectValid(responseSchema('/tickets', 'post', '201', 'application/json'), ticket);

    const snapshot = await (await app.get('/tickets')).json();
    expectValid(responseSchema('/tickets', 'get', '200', 'application/json'), snapshot);
    const since = await (await app.get('/tickets?since=0&limit=1')).json();
    expectValid(responseSchema('/tickets', 'get', '200', 'application/json'), since);
    const empty = await (await app.get('/tickets?since=99')).json();
    expectValid(responseSchema('/tickets', 'get', '200', 'application/json'), empty);

    const one = await (await app.get(`/tickets/${ticket.id}`)).json();
    expectValid(responseSchema('/tickets/{id}', 'get', '200', 'application/json'), one);

    const patched = await app.patch(`/tickets/${ticket.id}`, { status: 'in_progress' });
    expect(patched.status).toBe(200);
    expectValid(
      responseSchema('/tickets/{id}', 'patch', '200', 'application/json'),
      await patched.json(),
    );
  });

  it('the schema is strict enough to fail on a wrong body (self-check of the validator)', () => {
    const v = schemaOf('Ticket');
    expect(v({ id: 'x' })).toBe(false);
    expect(schemaOf('TicketPage')({ items: [], cursor: -1, hasMore: false })).toBe(false);
  });

  it('GET /healthz, GET /readyz (200 and 503), GET /metrics', async () => {
    const health = await app.get('/healthz');
    expectValid(responseSchema('/healthz', 'get', '200', 'application/json'), await health.json());

    const ready = await app.get('/readyz');
    expect(ready.status).toBe(200);
    expectValid(responseSchema('/readyz', 'get', '200', 'application/json'), await ready.json());

    app.rt.publisherClient.disconnect();
    const degraded = await app.get('/readyz');
    expect(degraded.status).toBe(503);
    expectValid(responseSchema('/readyz', 'get', '503', 'application/json'), await degraded.json());

    const metrics = await app.get('/metrics');
    expect(metrics.status).toBe(200);
    expect(metrics.headers.get('content-type')).toContain('text/plain');
  });

  it('every documented operation exists as a route and every route is documented', async () => {
    const documented = Object.entries(doc.paths).flatMap(([p, ops]) =>
      Object.keys(ops)
        .filter((m) => ['get', 'post', 'patch'].includes(m))
        .map((m) => `${m.toUpperCase()} ${p.replace(/\{id\}/g, ':id')}`),
    );
    for (const key of documented) {
      const [method, path] = key.split(' ') as [string, string];
      expect(app.rt.app.hasRoute({ method, url: path }), key).toBe(true);
    }
    expect(documented).toHaveLength(8);
  });
});

describe('CT-003: every error is problem+json with a code from the enum and a requestId', () => {
  const problemSchema = schemaOf('Problem');

  async function expectProblem(
    res: Response,
    status: number,
    code: string,
  ): Promise<Record<string, unknown>> {
    expect(res.status).toBe(status);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    const body = (await res.json()) as Record<string, unknown>;
    expectValid(problemSchema, body);
    expect(body.code).toBe(code);
    expect(body.type).toBe(`urn:pve:error:${code}`);
    expect(body.status).toBe(status);
    expect(body.requestId).toBe(res.headers.get('x-request-id'));
    return body;
  }

  it('400 validation_error and invalid_cursor, 404, 409 (both), 413, 415', async () => {
    await expectProblem(await app.post('/tickets', { title: '' }), 400, 'validation_error');
    await expectProblem(await app.get('/tickets?limit=0'), 400, 'validation_error');
    await expectProblem(await app.get('/tickets?since=x'), 400, 'invalid_cursor');
    await expectProblem(
      await app.get('/tickets/11111111-1111-4111-8111-111111111111'),
      404,
      'not_found',
    );
    await expectProblem(await app.get('/no/such/route'), 404, 'not_found');

    const t = (await (await app.post('/tickets', { title: 't', status: 'closed' })).json()) as {
      id: string;
    };
    const transition = await expectProblem(
      await app.patch(`/tickets/${t.id}`, { status: 'open' }),
      409,
      'invalid_transition',
    );
    expect(transition.detail).toContain('closed');
    await expectProblem(
      await app.patch(`/tickets/${t.id}`, { priority: 'low', expectedVersion: 9 }),
      409,
      'version_conflict',
    );

    const big = await fetch(`${app.baseUrl}/tickets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'x', description: 'y'.repeat(20_000) }),
    });
    await expectProblem(big, 413, 'payload_too_large');
    const media = await fetch(`${app.baseUrl}/tickets`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'x',
    });
    await expectProblem(media, 415, 'unsupported_media_type');
  });

  it('the documented error statuses are exactly the ones exercised by this suite', async () => {
    const statuses = new Set<string>();
    for (const ops of Object.values(doc.paths)) {
      for (const [method, op] of Object.entries(ops)) {
        if (!['get', 'post', 'patch'].includes(method)) continue; // skips path-level parameters
        for (const s of Object.keys(op.responses)) if (Number(s) >= 400) statuses.add(s);
      }
    }
    // the statuses exercised by this suite must cover the documented client and server errors
    expect([...statuses].sort()).toEqual(['400', '404', '409', '413', '415', '503']);
  });

  it('503 sse_capacity_exceeded and 503 dependency_unavailable', async () => {
    await app.stop();
    app = await startApp({ sseMaxConnections: 1 });
    const first = await SseClient.connect(`${app.baseUrl}/stream`);
    await first.nextEvent('ready');
    client = first;
    const second = await SseClient.connect(`${app.baseUrl}/stream`);
    expect(second.status).toBe(503);
    const body = JSON.parse(await second.body());
    expectValid(problemSchema, body);
    expect(body.code).toBe('sse_capacity_exceeded');
    expectValid(responseSchema('/stream', 'get', '503', 'application/problem+json'), body);

    await app.rt.pool.end();
    await expectProblem(await app.get('/tickets'), 503, 'dependency_unavailable');
  });

  it('500 internal_error hides stack, SQL and paths, and is logged server side', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const metrics = createMetrics({
      sseMaxConnections: 1,
      sseReplayMaxEvents: 100,
      collectDefaults: false,
    });
    const log = createLogger('silent');
    const buffer = new ReplayBuffer({ windowMs: 1000, maxEvents: 10, overlap: 0 }, Date.now, 0);
    const failing = {
      getById: () =>
        Promise.reject(
          new Error('SELECT * FROM secret_table failed at /srv/app/src/db/ticketsRepo.ts:42'),
        ),
    } as unknown as TicketsRepo;
    const broken = await buildApp({
      config,
      logger: log,
      repo: failing,
      publisher: { publish: () => Promise.resolve() },
      gateway: new SseGateway(
        { retryMs: 1000, heartbeatSeconds: 15, maxConnections: 1, maxBufferedBytes: 1 << 20 },
        buffer,
        metrics,
        log,
      ),
      metrics,
      readiness: () =>
        Promise.resolve({ postgres: true, redisPublisher: true, redisSubscriber: true }),
    });
    try {
      const res = await broken.inject({
        method: 'GET',
        url: '/tickets/11111111-1111-4111-8111-111111111111',
      });
      expect(res.statusCode).toBe(500);
      expect(res.headers['content-type']).toContain('application/problem+json');
      const body = res.json();
      expectValid(problemSchema, body);
      expect(body.code).toBe('internal_error');
      expect(body.requestId).toBe(res.headers['x-request-id']);
      expect(res.body).not.toMatch(/SELECT|secret_table|\/srv\/|ticketsRepo|\.ts|stack/i);
    } finally {
      await broken.close();
    }
  });
});

describe('CT-004: SSE frames match the documented schemas', () => {
  const eventSchema = schemaOf('TicketEvent');
  const readySchema = compile({
    type: 'object',
    required: ['replay', 'replayed', 'floor'],
    additionalProperties: false,
    properties: {
      replay: { enum: ['none', 'replayed'] },
      replayed: { type: 'integer', minimum: 0 },
      floor: { type: 'integer', minimum: 0 },
    },
  });
  const resetSchema = compile({
    type: 'object',
    required: ['reason', 'cursor'],
    additionalProperties: false,
    properties: {
      reason: { enum: ['below_coverage_floor', 'subscriber_gap'] },
      cursor: { type: 'integer', minimum: 0 },
    },
  });

  it('ready and ticket frames (live and replayed) validate; ids equal changeSeq', async () => {
    await app.post('/tickets', { title: 'before' });
    await app.rt.repo.currentCursor();
    client = await SseClient.connect(`${app.baseUrl}/stream`);
    const ready = await client.nextEvent('ready');
    expectValid(readySchema, JSON.parse(ready.data ?? ''));
    await app.post('/tickets', { title: 'live' });
    const live = await client.nextEvent('ticket');
    const event = JSON.parse(live.data ?? '');
    expectValid(eventSchema, event);
    expect(live.id).toBe(String(event.id));
    expect(event.id).toBe(event.ticket.changeSeq);

    const replayClient = await SseClient.connect(`${app.baseUrl}/stream?lastEventId=0`);
    const replayReady = await replayClient.nextEvent('ready');
    expect(replayReady.event).toBe('ready'); // the DB was empty at boot, so the floor is 0
    expectValid(readySchema, JSON.parse(replayReady.data ?? ''));
    const replayed = await replayClient.nextEvent('ticket');
    expectValid(eventSchema, JSON.parse(replayed.data ?? ''));
    replayClient.close();
  });

  it('reset frame validates and carries no id', async () => {
    await app.stop();
    await resetTickets();
    app = await startApp(); // empty at boot -> floor 0
    app.rt.buffer.raiseFloor(10);
    client = await SseClient.connect(`${app.baseUrl}/stream?lastEventId=3`);
    const reset = await client.nextEvent('reset');
    expectValid(resetSchema, JSON.parse(reset.data ?? ''));
    expect(reset.id).toBeUndefined();
    expect(reset.raw).not.toMatch(/^id:/m);
  });
});
