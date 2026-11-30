/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        clientState.ts
 * @description Connection states shared by both hooks (events machine of docs/03 6.2, plus "polling").
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export type ClientState =
  'loading_snapshot' | 'connecting' | 'open' | 'reconnecting' | 'retry_wait' | 'polling';
