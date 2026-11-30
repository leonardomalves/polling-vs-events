/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        clientWorker.ts
 * @description worker_threads entry: hosts a group of simulated clients and answers RPC messages from the harness.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { parentPort, workerData } from 'node:worker_threads';
import { ClientHost } from './host.js';
import type { HostOptions } from './host.js';

export type WorkerRequest =
  | { id: number; type: 'start' }
  | { id: number; type: 'window'; startMs: number }
  | { id: number; type: 'stats' }
  | { id: number; type: 'samples' }
  | { id: number; type: 'verify'; expected: Array<[string, number]> }
  | { id: number; type: 'stop' };

if (!parentPort) throw new Error('clientWorker deve ser executado como worker_thread');
const port = parentPort;
const host = new ClientHost(workerData as HostOptions);

port.on('message', (msg: WorkerRequest) => {
  void (async () => {
    switch (msg.type) {
      case 'start':
        host.start();
        port.postMessage({ id: msg.id, result: true });
        break;
      case 'window':
        host.setWindowStart(msg.startMs);
        port.postMessage({ id: msg.id, result: true });
        break;
      case 'stats':
        port.postMessage({ id: msg.id, result: host.stats() });
        break;
      case 'samples': {
        const samples = host.samples();
        port.postMessage({ id: msg.id, result: samples }, [samples.buffer as ArrayBuffer]);
        break;
      }
      case 'verify':
        port.postMessage({ id: msg.id, result: host.verify(msg.expected) });
        break;
      case 'stop':
        await host.stop();
        port.postMessage({ id: msg.id, result: true });
        break;
    }
  })();
});
