/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        hardware.ts
 * @description Collects the hardware and environment block of the report and the commit hash.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { BenchReport } from './report/schema.js';
import type { DockerClient } from './samplers/dockerStats.js';

const execFileAsync = promisify(execFile);

export async function collectHardware(
  docker: Pick<DockerClient, 'version' | 'info'> | null,
): Promise<BenchReport['hardware']> {
  const cpus = os.cpus();
  let dockerVersion = 'indisponível';
  let dockerCpus: number | null = null;
  let osText = `${os.type()} ${os.release()} (${os.arch()})`;
  let memGiB = os.totalmem() / 1024 ** 3;
  if (docker) {
    try {
      dockerVersion = await docker.version();
      const info = await docker.info();
      dockerCpus = info.ncpu;
      if (info.memBytes) memGiB = info.memBytes / 1024 ** 3;
      osText = `${info.os}; ${osText}`;
    } catch {
      // keep what the local OS reports
    }
  }
  return {
    cpuModel: cpus[0]?.model.trim() ?? 'desconhecido',
    cpuCount: cpus.length,
    memGiB: Math.round(memGiB * 10) / 10,
    os: osText,
    dockerVersion,
    dockerCpus,
  };
}

/** `GIT_SHA` from the environment, else `git rev-parse HEAD`, else "unknown" (the image has no .git). */
export async function resolveGitSha(
  env: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  const fromEnv = env['GIT_SHA']?.trim();
  if (fromEnv) return fromEnv;
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { timeout: 3000 });
    const sha = stdout.trim();
    if (/^[0-9a-f]{7,40}$/.test(sha)) return sha;
  } catch {
    // not a git checkout
  }
  return 'unknown';
}
