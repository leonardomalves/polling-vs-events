/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        http.ts
 * @description Small undici helpers (JSON GET/POST, text GET) shared by the orchestrator, samplers and chaos scenarios.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { request } from 'undici';
import type { Dispatcher } from 'undici';

export interface HttpResult<T> {
  status: number;
  body: T;
}

export interface HttpOptions {
  dispatcher?: Dispatcher;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export async function getText(url: string, opts: HttpOptions = {}): Promise<HttpResult<string>> {
  const res = await request(url, {
    method: 'GET',
    headersTimeout: opts.timeoutMs ?? 10_000,
    bodyTimeout: opts.timeoutMs ?? 10_000,
    ...(opts.dispatcher ? { dispatcher: opts.dispatcher } : {}),
    ...(opts.headers ? { headers: opts.headers } : {}),
  });
  return { status: res.statusCode, body: await res.body.text() };
}

export async function getJson<T = unknown>(
  url: string,
  opts: HttpOptions = {},
): Promise<HttpResult<T | null>> {
  const { status, body } = await getText(url, opts);
  let parsed: T | null = null;
  try {
    parsed = JSON.parse(body) as T;
  } catch {
    parsed = null;
  }
  return { status, body: parsed };
}

export async function sendJson<T = unknown>(
  method: 'POST' | 'PATCH',
  url: string,
  payload: unknown,
  opts: HttpOptions = {},
): Promise<HttpResult<T | null>> {
  const res = await request(url, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
    body: JSON.stringify(payload),
    headersTimeout: opts.timeoutMs ?? 10_000,
    bodyTimeout: opts.timeoutMs ?? 10_000,
    ...(opts.dispatcher ? { dispatcher: opts.dispatcher } : {}),
  });
  const text = await res.body.text();
  let parsed: T | null = null;
  try {
    parsed = JSON.parse(text) as T;
  } catch {
    parsed = null;
  }
  return { status: res.statusCode, body: parsed };
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Trims a trailing slash so that `${base}/path` is always well formed. */
export const trimBase = (base: string): string => base.replace(/\/+$/, '');
