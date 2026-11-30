/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        dockerStats.ts
 * @description Docker Engine API client over the unix socket: container stats sampled at 1 Hz, version/info and container control.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Agent, request } from 'undici';
import type { Dispatcher } from 'undici';
import { memoryUsageBytes } from '../stats/cpu.js';
import type { CpuSample, DockerMemoryStats } from '../stats/cpu.js';
import { sleep } from '../http.js';

export interface StatsSample extends CpuSample {
  memBytes: number;
  onlineCpus: number;
}

interface RawStats {
  read?: string;
  cpu_stats?: { cpu_usage?: { total_usage?: number }; online_cpus?: number };
  memory_stats?: DockerMemoryStats;
}

export class DockerClient {
  private readonly dispatcher: Dispatcher;
  private readonly base: string;

  /**
   * `endpoint` is a unix socket path (default, /var/run/docker.sock) or, for engines exposed on TCP,
   * a `tcp://host:port` or `http://host:port` address.
   */
  constructor(endpoint: string) {
    const tcp = /^(?:tcp|http):\/\/(.+)$/.exec(endpoint);
    if (tcp) {
      this.base = `http://${(tcp[1] as string).replace(/\/+$/, '')}`;
      this.dispatcher = new Agent({ pipelining: 0 });
    } else {
      this.base = 'http://docker';
      this.dispatcher = new Agent({ connect: { socketPath: endpoint }, pipelining: 0 });
    }
  }

  async close(): Promise<void> {
    await this.dispatcher.close();
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
  ): Promise<{ status: number; text: string }> {
    const res = await request(`${this.base}${path}`, {
      method,
      dispatcher: this.dispatcher,
      headersTimeout: 60_000,
      bodyTimeout: 60_000,
    });
    return { status: res.statusCode, text: await res.body.text() };
  }

  async version(): Promise<string> {
    const { status, text } = await this.call('GET', '/version');
    if (status !== 200) throw new Error(`Docker Engine API /version respondeu ${status}`);
    return (JSON.parse(text) as { Version?: string }).Version ?? 'desconhecida';
  }

  async info(): Promise<{ ncpu: number | null; memBytes: number | null; os: string }> {
    const { status, text } = await this.call('GET', '/info');
    if (status !== 200) throw new Error(`Docker Engine API /info respondeu ${status}`);
    const j = JSON.parse(text) as { NCPU?: number; MemTotal?: number; OperatingSystem?: string };
    return {
      ncpu: j.NCPU ?? null,
      memBytes: j.MemTotal ?? null,
      os: j.OperatingSystem ?? 'desconhecido',
    };
  }

  /** True when the container exists (running or not). */
  async exists(name: string): Promise<boolean> {
    const { status } = await this.call('GET', `/containers/${encodeURIComponent(name)}/json`);
    return status === 200;
  }

  /** One stats reading (`stream=false`: the daemon waits about one second to fill the previous-sample fields). */
  async stats(name: string): Promise<StatsSample> {
    const { status, text } = await this.call(
      'GET',
      `/containers/${encodeURIComponent(name)}/stats?stream=false`,
    );
    if (status !== 200) throw new Error(`stats de ${name}: HTTP ${status}`);
    const raw = JSON.parse(text) as RawStats;
    const total = raw.cpu_stats?.cpu_usage?.total_usage;
    if (typeof total !== 'number') throw new Error(`stats de ${name}: sem cpu_usage.total_usage`);
    const at = raw.read ? Date.parse(raw.read) : Date.now();
    return {
      atMs: Number.isNaN(at) ? Date.now() : at,
      totalUsageNs: total,
      memBytes: memoryUsageBytes(raw.memory_stats ?? {}),
      onlineCpus: raw.cpu_stats?.online_cpus ?? 1,
    };
  }

  async stop(name: string, graceSeconds = 5): Promise<void> {
    const { status, text } = await this.call(
      'POST',
      `/containers/${encodeURIComponent(name)}/stop?t=${graceSeconds}`,
    );
    if (status !== 204 && status !== 304) throw new Error(`stop ${name}: HTTP ${status} ${text}`);
  }

  async start(name: string): Promise<void> {
    const { status, text } = await this.call(
      'POST',
      `/containers/${encodeURIComponent(name)}/start`,
    );
    if (status !== 204 && status !== 304) throw new Error(`start ${name}: HTTP ${status} ${text}`);
  }

  async restart(name: string, graceSeconds = 5): Promise<void> {
    const { status, text } = await this.call(
      'POST',
      `/containers/${encodeURIComponent(name)}/restart?t=${graceSeconds}`,
    );
    if (status !== 204) throw new Error(`restart ${name}: HTTP ${status} ${text}`);
  }
}

/** Collects stats samples for several containers, each at about 1 Hz, until stopped. */
export class StatsSampler {
  private readonly samples = new Map<string, StatsSample[]>();
  private readonly errors = new Map<string, string>();
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(
    private readonly docker: Pick<DockerClient, 'stats'>,
    private readonly names: readonly string[],
    private readonly intervalMs = 1000,
  ) {
    for (const n of names) this.samples.set(n, []);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loops = this.names.map((n) => this.loop(n));
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
  }

  samplesOf(name: string): readonly StatsSample[] {
    return this.samples.get(name) ?? [];
  }

  errorOf(name: string): string | undefined {
    return this.errors.get(name);
  }

  private async loop(name: string): Promise<void> {
    while (this.running) {
      const t0 = Date.now();
      try {
        const s = await this.docker.stats(name);
        this.samples.get(name)?.push(s);
        this.errors.delete(name);
      } catch (err) {
        this.errors.set(name, err instanceof Error ? err.message : String(err));
      }
      const wait = this.intervalMs - (Date.now() - t0);
      if (wait > 0 && this.running) await sleep(wait);
    }
  }
}
