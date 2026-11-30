/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        json.d.ts
 * @description Test-only typing: Response.json() yields any, so assertions can read response bodies directly.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

declare global {
  interface Response {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    json(): Promise<any>;
  }
}

export {};
