#!/usr/bin/env node
import process from 'node:process';

import {HttpEndpoint} from '~/http';
import {Sessions} from '~/sessions';
import {RailTools} from '~/tools';
import {RailTransport} from '~/transport';
import {logger, prepareProcess, readConfig, reportStart, startUpstream} from '~/upstream';

const PORT_FLAG = '--httpPort';
const DEFAULT_PORT = 7792;
const MINUTE_MS = 60 * 1000;

function takePort(argv: string[]): number {
  const index = argv.indexOf(PORT_FLAG);
  if (index < 0) {
    return DEFAULT_PORT;
  }
  const [, value] = argv.splice(index, 2);
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${PORT_FLAG}: expected a port number.`);
  }
  return port;
}

const port = takePort(process.argv);
prepareProcess(readConfig());

const sessions = new Sessions(async transport => {
  const upstream = await startUpstream(readConfig());
  await upstream.server.connect(
      new RailTransport(transport, new RailTools(upstream)));
  return upstream.server;
}, {sleepAfterMs: 15 * MINUTE_MS, forgetAfterMs: 24 * 60 * MINUTE_MS});

setInterval(() => {
  sessions.sweep().catch(error => {
    logger?.('Failed to close idle sessions', error);
  });
}, MINUTE_MS).unref();

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.on(signal, () => {
    void sessions.close().finally(() => process.exit(0));
  });
}

await new HttpEndpoint(sessions).listen(port);
reportStart(readConfig().resolved);
console.error(`rail-mcp is listening on http://127.0.0.1:${port}/mcp`);
