/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        errors.ts
 * @description RFC 9457 problem+json errors with the stable code set of docs/03, section 3, and the global handlers.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { FieldError } from '../domain/ticket.js';

export const ERROR_CODES = [
  'validation_error',
  'invalid_cursor',
  'not_found',
  'version_conflict',
  'invalid_transition',
  'payload_too_large',
  'unsupported_media_type',
  'sse_capacity_exceeded',
  'dependency_unavailable',
  'internal_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const TITLES: Record<ErrorCode, string> = {
  validation_error: 'Entrada inválida',
  invalid_cursor: 'Cursor inválido',
  not_found: 'Recurso não encontrado',
  version_conflict: 'Conflito de versão',
  invalid_transition: 'Transição de status inválida',
  payload_too_large: 'Corpo da requisição grande demais',
  unsupported_media_type: 'Tipo de mídia não suportado',
  sse_capacity_exceeded: 'Capacidade de conexões esgotada',
  dependency_unavailable: 'Dependência indisponível',
  internal_error: 'Erro interno',
};

const STATUS: Record<ErrorCode, number> = {
  validation_error: 400,
  invalid_cursor: 400,
  not_found: 404,
  version_conflict: 409,
  invalid_transition: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  sse_capacity_exceeded: 503,
  dependency_unavailable: 503,
  internal_error: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly extra: { headers?: Record<string, string>; errors?: FieldError[] } = {},
  ) {
    super(detail ?? TITLES[code]);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  code: ErrorCode;
  requestId?: string;
  errors?: FieldError[];
}

export function buildProblem(
  code: ErrorCode,
  requestId: string | undefined,
  detail?: string,
  errors?: FieldError[],
): Problem {
  const p: Problem = {
    type: `urn:pve:error:${code}`,
    title: TITLES[code],
    status: STATUS[code],
    code,
  };
  if (detail !== undefined) p.detail = detail;
  if (requestId !== undefined) p.requestId = requestId;
  if (errors !== undefined && errors.length > 0) p.errors = errors;
  return p;
}

const DEPENDENCY_PG_CODES = new Set([
  '57014',
  '57P01',
  '57P02',
  '57P03',
  '53300',
  '53400',
  '40001',
]);
const DEPENDENCY_NET_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENETUNREACH',
]);

/** Pool without a connection, statement timeout, or Postgres down (docs/03, section 10). */
export function isDependencyError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; message?: unknown; errors?: unknown };
  if (typeof e.code === 'string') {
    if (e.code.startsWith('08') || DEPENDENCY_PG_CODES.has(e.code)) return true;
    if (DEPENDENCY_NET_CODES.has(e.code)) return true;
  }
  if (Array.isArray(e.errors) && e.errors.length > 0 && e.errors.every(isDependencyError))
    return true;
  if (typeof e.message === 'string') {
    return (
      e.message.includes('timeout exceeded when trying to connect') ||
      e.message.includes('Connection terminated') ||
      e.message.includes('Client has encountered a connection error') ||
      e.message.includes('Cannot use a pool after calling end')
    );
  }
  return false;
}

export function sendProblem(
  reply: FastifyReply,
  code: ErrorCode,
  detail?: string,
  extra: AppError['extra'] = {},
): FastifyReply {
  const body = buildProblem(code, reply.request.id, detail, extra.errors);
  for (const [k, v] of Object.entries(extra.headers ?? {})) reply.header(k, v);
  return reply
    .code(body.status)
    .type('application/problem+json; charset=utf-8')
    .send(JSON.stringify(body));
}

function mapFastifyError(error: FastifyError): { code: ErrorCode; detail?: string } | null {
  switch (error.code) {
    case 'FST_ERR_CTP_BODY_TOO_LARGE':
      return { code: 'payload_too_large', detail: 'Request body exceeds the configured limit' };
    case 'FST_ERR_CTP_INVALID_MEDIA_TYPE':
      return { code: 'unsupported_media_type', detail: 'Content-Type must be application/json' };
    case 'FST_ERR_CTP_INVALID_JSON_BODY':
    case 'FST_ERR_CTP_EMPTY_JSON_BODY':
    case 'FST_ERR_CTP_INVALID_CONTENT_LENGTH':
      return { code: 'validation_error', detail: 'Request body is not valid JSON' };
    default:
      return null;
  }
}

/** Global mapping to problem+json; stacks and driver messages go to the log, never to the response. */
export function installErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler(
    (error: FastifyError | AppError, request: FastifyRequest, reply: FastifyReply) => {
      if (error instanceof AppError) {
        return sendProblem(reply, error.code, error.detail, error.extra);
      }
      const mapped = mapFastifyError(error as FastifyError);
      if (mapped) return sendProblem(reply, mapped.code, mapped.detail);
      if (isDependencyError(error)) {
        request.log.error({ err: error }, 'dependency_error');
        return sendProblem(reply, 'dependency_unavailable', 'A required dependency is unavailable');
      }
      request.log.error({ err: error }, 'internal_error');
      return sendProblem(reply, 'internal_error', 'Unexpected error');
    },
  );

  app.setNotFoundHandler((request, reply) => sendProblem(reply, 'not_found', 'Route not found'));
}
