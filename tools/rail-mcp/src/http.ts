import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http';

import type {Session, Sessions} from '~/sessions';
import type {Message} from '~/transport';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const SESSION_HEADER = 'mcp-session-id';
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const KEEP_ALIVE_MS = 15000;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function assertLocal(request: IncomingMessage) {
  const host = (request.headers.host ?? '').replace(/:\d+$/, '');
  if (!LOCAL_HOSTS.has(host) || request.headers.origin !== undefined) {
    throw new HttpError(403, 'Only local programs may connect.');
  }
}

async function readMessage(request: IncomingMessage): Promise<Message> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'The message is too large.');
    }
    chunks.push(chunk);
  }
  let message: unknown;
  try {
    message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The body is not valid JSON.');
  }
  if (typeof message !== 'object' || message === null ||
      Array.isArray(message)) {
    throw new HttpError(400, 'Expected one JSON-RPC message.');
  }
  return message as Message;
}

function openStream(response: ServerResponse, sessionId: string) {
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    [SESSION_HEADER]: sessionId,
  });
  response.flushHeaders();
  const keepAlive = setInterval(() => response.write(':\n\n'), KEEP_ALIVE_MS);
  response.on('close', () => clearInterval(keepAlive));
  return (message: Message|undefined) => {
    if (message) {
      response.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
    } else {
      response.end();
    }
  };
}

function sendError(response: ServerResponse, error: unknown) {
  if (response.headersSent) {
    response.end();
    return;
  }
  const status = error instanceof HttpError ? error.status : 500;
  const message = error instanceof Error ? error.message : String(error);
  response.writeHead(status, {'content-type': 'application/json'});
  response.end(JSON.stringify(
      {jsonrpc: '2.0', id: null, error: {code: -32000, message}}));
}

export class HttpEndpoint {
  constructor(private readonly sessions: Sessions) {}

  listen(port: number): Promise<Server> {
    const server = createServer((request, response) => {
      this.handle(request, response)
          .catch(error => sendError(response, error));
    });
    server.requestTimeout = 0;
    const {promise, resolve, reject} = Promise.withResolvers<Server>();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
    return promise;
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    assertLocal(request);
    const {pathname} = new URL(request.url ?? '/', 'http://localhost');
    if (!pathname.endsWith('/mcp')) {
      throw new HttpError(404, 'Not found.');
    }
    switch (request.method) {
      case 'POST':
        return this.post(request, response);
      case 'GET': {
        const {id, session} = this.sessionOf(request);
        response.on('close', session.listen(openStream(response, id)));
        return;
      }
      case 'DELETE':
        await this.sessions.remove(this.sessionOf(request).id);
        response.writeHead(204).end();
        return;
      default:
        throw new HttpError(405, 'Method not allowed.');
    }
  }

  private async post(request: IncomingMessage, response: ServerResponse) {
    const message = await readMessage(request);
    if (message.method === 'initialize') {
      const {id, session} = this.sessions.create();
      await this.answer(message, response, id, session);
      return;
    }
    const {id, session} = this.sessionOf(request);
    if (message.id === undefined || message.method === undefined) {
      await session.notify(message);
      response.writeHead(202).end();
      return;
    }
    await this.answer(message, response, id, session);
  }

  private async answer(
      message: Message, response: ServerResponse, id: string,
      session: Session) {
    const deliver = openStream(response, id);
    const answer = await session.request(message).catch(
        (error: unknown): Message => ({
          jsonrpc: '2.0',
          id: message.id,
          error: {code: -32603, message: String(error)},
        }));
    deliver(answer);
    deliver(undefined);
  }

  private sessionOf(request: IncomingMessage): {id: string, session: Session} {
    const id = request.headers[SESSION_HEADER];
    if (typeof id !== 'string') {
      throw new HttpError(400, `The ${SESSION_HEADER} header is missing.`);
    }
    const session = this.sessions.get(id);
    if (!session) {
      throw new HttpError(404, 'The session does not exist.');
    }
    return {id, session};
  }
}
