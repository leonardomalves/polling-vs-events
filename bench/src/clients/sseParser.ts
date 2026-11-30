/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sseParser.ts
 * @description Incremental text/event-stream parser (frames split across chunks, CRLF, comments ignored).
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export interface SseFrame {
  event: string;
  data: string;
  id?: string;
  retry?: number;
}

export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private id: string | undefined;
  private retry: number | undefined;
  private hasFields = false;

  /** Feeds a decoded text chunk and returns the frames completed by it. */
  feed(chunk: string): SseFrame[] {
    this.buffer += chunk;
    const frames: SseFrame[] = [];
    let start = 0;
    for (;;) {
      const lf = this.buffer.indexOf('\n', start);
      const cr = this.buffer.indexOf('\r', start);
      let end = lf;
      let skip = 1;
      if (cr !== -1 && (lf === -1 || cr < lf)) {
        end = cr;
        // CRLF counts as one terminator; a CR at the very end may still be followed by LF
        if (this.buffer[cr + 1] === '\n') skip = 2;
        else if (cr + 1 >= this.buffer.length) break;
      }
      if (end === -1) break;
      const line = this.buffer.slice(start, end);
      start = end + skip;
      const frame = this.line(line);
      if (frame) frames.push(frame);
    }
    this.buffer = this.buffer.slice(start);
    return frames;
  }

  private line(line: string): SseFrame | null {
    if (line === '') {
      if (!this.hasFields) return null;
      const frame: SseFrame = {
        event: this.event === '' ? 'message' : this.event,
        data: this.data.join('\n'),
        ...(this.id !== undefined ? { id: this.id } : {}),
        ...(this.retry !== undefined ? { retry: this.retry } : {}),
      };
      this.event = '';
      this.data = [];
      this.id = undefined;
      this.retry = undefined;
      this.hasFields = false;
      return frame;
    }
    if (line.startsWith(':')) return null; // comment (heartbeat)
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    switch (field) {
      case 'event':
        this.event = value;
        this.hasFields = true;
        break;
      case 'data':
        this.data.push(value);
        this.hasFields = true;
        break;
      case 'id':
        this.id = value;
        this.hasFields = true;
        break;
      case 'retry': {
        const n = Number(value);
        if (/^\d+$/.test(value) && Number.isFinite(n)) this.retry = n;
        this.hasFields = true;
        break;
      }
      default:
        break;
    }
    return null;
  }
}
