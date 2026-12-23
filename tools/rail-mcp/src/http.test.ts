import {afterEach, beforeEach, expect, test} from 'bun:test';
import type {Server} from 'node:http';
import type {AddressInfo} from 'node:net';

import {HttpEndpoint} from '~/http';
import {Sessions} from '~/sessions';
import type {Message, Transport} from '~/transport';

const MINUTE = 60000;

let started: Transport[] = [];
let closed = 0;
let sessions: Sessions;
let server: Server;
let url = '';

async function echoBackend(transport: Transport) {
  started.push(transport);
  let calls = 0;
  transport.onmessage = message => {
    if (message.id === undefined || message.params?.name === 'hang') {
      return;
    }
    calls += message.method === 'tools/call' ? 1 : 0;
    void transport.send(
        {jsonrpc: '2.0', id: message.id, result: {method: message.method, calls}});
  };
  return {
    close: async () => {
      closed++;
    },
  };
}

function post(message: object, headers: Record<string, string> = {}) {
  return fetch(url, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...headers},
    body: JSON.stringify({jsonrpc: '2.0', ...message}),
  });
}

async function answerOf(response: Response): Promise<Message> {
  const data = (await response.text())
                   .split('\n')
                   .find(line => line.startsWith('data: '));
  return JSON.parse(data!.slice('data: '.length));
}

async function connect() {
  const response = await post({id: 0, method: 'initialize', params: {}});
  await response.text();
  const session = {'mcp-session-id': response.headers.get('mcp-session-id')!};
  const call = (id: number, name = 'echo') =>
      post({id, method: 'tools/call', params: {name}}, session);
  return {session, call};
}

beforeEach(async () => {
  started = [];
  closed = 0;
  sessions = new Sessions(
      echoBackend, {sleepAfterMs: 15 * MINUTE, forgetAfterMs: 60 * MINUTE});
  server = await new HttpEndpoint(sessions).listen(0);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterEach(async () => {
  await sessions.close();
  server.closeAllConnections();
  server.close();
});

test('each client gets a backend of its own', async () => {
  const [first, second] = [await connect(), await connect()];
  await answerOf(await first.call(1));
  expect((await answerOf(await first.call(2))).result?.calls).toBe(2);
  expect((await answerOf(await second.call(1))).result?.calls).toBe(1);
  expect(started).toHaveLength(2);
});

test('a stuck call holds back no other client', async () => {
  const [stuck, free] = [await connect(), await connect()];
  const hanging = await stuck.call(1, 'hang');
  expect(hanging.status).toBe(200);
  expect((await answerOf(await free.call(1))).result?.calls).toBe(1);
  await post(
      {method: 'notifications/cancelled', params: {requestId: 1}},
      stuck.session);
  expect((await hanging.text()).includes('data:')).toBe(false);
});

test('an idle session closes its backend and comes back on demand',
    async () => {
  const {call} = await connect();
  await answerOf(await call(1));
  await sessions.sweep(Date.now() + 16 * MINUTE);
  expect(closed).toBe(1);
  expect((await answerOf(await call(2))).result?.calls).toBe(1);
  expect(started).toHaveLength(2);
});

test('sessions that ended or were forgotten answer not found', async () => {
  const [ended, forgotten] = [await connect(), await connect()];
  await fetch(url, {method: 'DELETE', headers: ended.session});
  expect((await ended.call(1)).status).toBe(404);
  await sessions.sweep(Date.now() + 61 * MINUTE);
  expect((await forgotten.call(1)).status).toBe(404);
  expect(closed).toBe(2);
});

test('messages the server starts reach the listening client', async () => {
  const {session} = await connect();
  await started[0]!.send({jsonrpc: '2.0', id: 7, method: 'roots/list'});
  const stream = await fetch(url, {headers: session});
  const reader = stream.body!.getReader();
  const {value} = await reader.read();
  expect(new TextDecoder().decode(value)).toContain('"roots/list"');
  await reader.cancel();
});

test('web pages and bad requests are refused', async () => {
  const ping = {id: 1, method: 'ping'};
  expect((await post(ping, {origin: 'https://evil.example'})).status).toBe(403);
  expect((await post(ping, {host: 'evil.example'})).status).toBe(403);
  expect((await post(ping)).status).toBe(400);
  expect((await fetch(url, {method: 'POST', body: '{'})).status).toBe(400);
  expect(started).toHaveLength(0);
});
