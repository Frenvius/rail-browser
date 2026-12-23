import {setTimeout as sleep} from 'node:timers/promises';

import type {ShellState} from '~/spaces';
import {type CdpConnection, type CdpSession, type CdpTargetInfo, logger, type McpContext} from '~/upstream';

export interface ShellWindow {
  target: CdpTargetInfo;
  state: ShellState;
}

const SHELL_TARGET_TYPE = 'browser_ui';
const SHELL_URL = 'chrome://webui-browser/';

const READ_STATE = `(async () => {
  const automation = window.railAutomation;
  if (!automation) {
    return null;
  }
  return {
    spaces: automation.spaces(),
    tabs: await automation.tabs(),
    sleeping: automation.sleeping?.() ?? [],
  };
})()`;

const LOAD_TIMEOUT_MS = 10000;
const LOAD_INTERVAL_MS = 200;
const IS_LOADED =
    `document.readyState === 'complete' && location.href !== 'about:blank'`;

let lastAttach: Promise<unknown> = Promise.resolve();

function attach(
    connection: CdpConnection, target: CdpTargetInfo): Promise<CdpSession> {
  const session = lastAttach.then(() => connection.createSession(target));
  lastAttach = session.catch(() => undefined);
  return session;
}

async function evaluate<T>(
    connection: CdpConnection, target: CdpTargetInfo,
    expression: string): Promise<T> {
  const session = await attach(connection, target);
  try {
    const {result, exceptionDetails} = await session.send(
        'Runtime.evaluate',
        {expression, awaitPromise: true, returnByValue: true});
    if (exceptionDetails) {
      throw new Error(
          exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  } finally {
    await session.detach();
  }
}

export async function readWindows(context: McpContext):
    Promise<ShellWindow[]> {
  const connection = (await context.ensureBrowser())._connection;
  const {targetInfos} =
      await connection.send('Target.getTargets', {filter: [{}]});
  const shells = (targetInfos as CdpTargetInfo[])
                     .filter(
                         target => target.type === SHELL_TARGET_TYPE &&
                             target.url === SHELL_URL);
  const states = await Promise.all(shells.map(
      target => evaluate<ShellState|null>(connection, target, READ_STATE)));
  return shells.flatMap((target, index) => {
    const state = states[index];
    return state ? [{target, state}] : [];
  });
}

export async function openTab(
    context: McpContext, window: ShellWindow, spaceId: string): Promise<string> {
  const connection = (await context.ensureBrowser())._connection;
  return evaluate<string>(
      connection, window.target,
      `window.railAutomation.open(${JSON.stringify(spaceId)}, 'about:blank')`);
}

export async function wakeTab(
    context: McpContext, windows: ShellWindow[], key: string): Promise<string> {
  const connection = (await context.ensureBrowser())._connection;
  for (const {target} of windows) {
    const targetId = await evaluate<string>(
        connection, target,
        `window.railAutomation.wake?.(${JSON.stringify(key)}) ?? ''`);
    if (targetId) {
      return targetId;
    }
  }
  return '';
}

export async function closeTab(
    context: McpContext, window: ShellWindow, key: string): Promise<boolean> {
  const connection = (await context.ensureBrowser())._connection;
  return evaluate<boolean>(
      connection, window.target,
      `window.railAutomation.close(${JSON.stringify(key)})`);
}

export async function waitForLoad(context: McpContext, targetId: string) {
  const connection = (await context.ensureBrowser())._connection;
  await Promise.race([
    pollLoad(connection, {targetId, type: 'page', url: ''}),
    sleep(LOAD_TIMEOUT_MS),
  ]);
}

async function pollLoad(connection: CdpConnection, target: CdpTargetInfo) {
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const loaded = await evaluate<boolean>(connection, target, IS_LOADED)
                       .catch(error => {
                         logger?.('The waking page is not ready yet', error);
                         return false;
                       });
    if (loaded) {
      return;
    }
    await sleep(LOAD_INTERVAL_MS);
  }
}

export async function selectSpace(
    context: McpContext, window: ShellWindow,
    spaceId: string): Promise<boolean> {
  const connection = (await context.ensureBrowser())._connection;
  return evaluate<boolean>(
      connection, window.target,
      `window.railAutomation.select?.(${JSON.stringify(spaceId)}) ?? false`);
}
