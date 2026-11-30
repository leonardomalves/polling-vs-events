/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        main.ts
 * @description Entrypoint: loads configuration, starts the runtime, handles signals and fatal errors.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ConfigError, loadConfig } from './config.js';
import { createLogger, createRuntime } from './runtime.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`${err instanceof ConfigError ? err.message : String(err)}\n`);
    process.exit(1);
  }
  delete process.env.MIGRATE_DATABASE_URL; // admin URL is read once, only for the startup migration

  const log = createLogger(config.logLevel);
  const runtime = await createRuntime(config, log);

  const fatal = (err: unknown, msg: string): void => {
    log.fatal({ err }, msg);
    process.exit(1); // the compose restart policy brings the process back
  };
  process.on('unhandledRejection', (err) => fatal(err, 'unhandled_rejection'));
  process.on('uncaughtException', (err) => fatal(err, 'uncaught_exception'));

  const shutdown = (signal: string): void => {
    log.info({ signal }, 'signal_received');
    runtime
      .stop()
      .then(() => process.exit(0))
      .catch((err: unknown) => fatal(err, 'shutdown_failed'));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  await runtime.start();
}

main().catch((err: unknown) => {
  process.stderr.write(`startup failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
