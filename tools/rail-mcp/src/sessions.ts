import type {Message, Transport} from '~/transport';

export interface Backend {
  close(): Promise<void>;
}

export type StartBackend = (transport: Transport) => Promise<Backend>;

type Deliver = (message: Message|undefined) => void;

export interface SessionLimits {
  sleepAfterMs: number;
  forgetAfterMs: number;
}

const REVIVAL_ID = 'rail-session-revival';
const MAX_BACKLOG = 100;

class Channel implements Transport {
  onmessage?: Transport['onmessage'];
  onclose?: Transport['onclose'];
  onerror?: Transport['onerror'];

  constructor(private readonly deliver: (message: Message) => void) {}

  async start() {}

  async send(message: Message) {
    this.deliver(message);
  }

  async close() {
    this.onclose?.();
  }
}

interface Live {
  channel: Channel;
  backend: Backend;
}

export class Session {
  lastUsed = Date.now();

  private live?: Promise<Live>;
  private stream?: Deliver;
  private initialize?: Message;
  private readonly backlog: Message[] = [];
  private readonly waiting = new Map<Message['id'], Deliver>();

  constructor(private readonly startBackend: StartBackend) {}

  get awake(): boolean {
    return this.live !== undefined;
  }

  async request(message: Message): Promise<Message|undefined> {
    this.lastUsed = Date.now();
    const {channel} = await this.wake();
    if (message.method === 'initialize') {
      this.initialize = message;
    }
    return this.ask(channel, message);
  }

  async notify(message: Message) {
    this.lastUsed = Date.now();
    if (!this.live) {
      return;
    }
    const {channel} = await this.live;
    channel.onmessage?.(message);
    if (message.method === 'notifications/cancelled') {
      this.settle(message.params?.requestId as Message['id'], undefined);
    }
  }

  listen(deliver: Deliver): () => void {
    this.stream?.(undefined);
    this.stream = deliver;
    for (const message of this.backlog.splice(0)) {
      deliver(message);
    }
    return () => {
      if (this.stream === deliver) {
        this.stream = undefined;
      }
    };
  }

  async sleep() {
    const live = this.live;
    this.live = undefined;
    this.backlog.length = 0;
    for (const id of [...this.waiting.keys()]) {
      this.settle(id, {
        jsonrpc: '2.0',
        id,
        error: {code: -32000, message: 'The session was closed.'},
      });
    }
    await (await live)?.backend.close();
  }

  async end() {
    this.stream?.(undefined);
    this.stream = undefined;
    await this.sleep();
  }

  private wake(): Promise<Live> {
    if (!this.live) {
      const live = this.start();
      this.live = live;
      live.catch(() => {
        if (this.live === live) {
          this.live = undefined;
        }
      });
    }
    return this.live;
  }

  private async start(): Promise<Live> {
    const channel = new Channel(message => this.receive(message));
    const backend = await this.startBackend(channel);
    if (this.initialize) {
      await this.ask(channel, {...this.initialize, id: REVIVAL_ID});
      channel.onmessage?.(
          {jsonrpc: '2.0', method: 'notifications/initialized'});
    }
    return {channel, backend};
  }

  private ask(channel: Channel, message: Message): Promise<Message|undefined> {
    const {promise, resolve} = Promise.withResolvers<Message|undefined>();
    this.waiting.set(message.id, resolve);
    channel.onmessage?.(message);
    return promise;
  }

  private receive(message: Message) {
    this.lastUsed = Date.now();
    if (message.method === undefined) {
      this.settle(message.id, message);
      return;
    }
    if (this.stream) {
      this.stream(message);
      return;
    }
    this.backlog.push(message);
    this.backlog.splice(0, this.backlog.length - MAX_BACKLOG);
  }

  private settle(id: Message['id'], message: Message|undefined) {
    this.waiting.get(id)?.(message);
    this.waiting.delete(id);
  }
}

export class Sessions {
  private readonly byId = new Map<string, Session>();

  constructor(
      private readonly startBackend: StartBackend,
      private readonly limits: SessionLimits) {}

  create(): {id: string, session: Session} {
    const id = crypto.randomUUID();
    const session = new Session(this.startBackend);
    this.byId.set(id, session);
    return {id, session};
  }

  get(id: string): Session|undefined {
    return this.byId.get(id);
  }

  async remove(id: string) {
    const session = this.byId.get(id);
    this.byId.delete(id);
    await session?.end();
  }

  async sweep(now = Date.now()) {
    const {sleepAfterMs, forgetAfterMs} = this.limits;
    await Promise.all([...this.byId].map(async ([id, session]) => {
      const idle = now - session.lastUsed;
      if (idle >= forgetAfterMs) {
        await this.remove(id);
      } else if (idle >= sleepAfterMs && session.awake) {
        await session.sleep();
      }
    }));
  }

  async close() {
    await Promise.all([...this.byId.keys()].map(id => this.remove(id)));
  }
}
