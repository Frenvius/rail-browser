const CHECK_MS = 60 * 1000;
const PRESSURE_IDLE_MS = 5 * 60 * 1000;
const SETTLE_MS = 1000;
const MB_PER_GB = 1024;

export interface SleepCandidate {
  id: string;
  url: string;
}

export interface TabSleepHost {
  candidates(): SleepCandidate[];
  sleep(id: string): Promise<void>;
  memoryUse(): Promise<number>;
}

export function normalizeSleepSite(input: string): string {
  const text = input.trim().toLowerCase();
  if (!text) {
    return '';
  }
  try {
    const host =
        new URL(text.includes('://') ? text : `https://${text}`).hostname;
    return host.replace(/^www\./, '');
  } catch (e) {
    return '';
  }
}

export function isSleepException(url: string, sites: string[]): boolean {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch (e) {
    return false;
  }
  return sites.some(site => host === site || host.endsWith(`.${site}`));
}

export class TabSleep {
  private seen_ = new Map<string, number>();
  private timer_ = 0;
  private idleMs_ = 30 * 60 * 1000;
  private exceptions_: string[] = [];
  private limitMb_ = 0;
  private relieving_ = false;

  constructor(private readonly host_: TabSleepHost) {}

  start() {
    this.stop();
    this.timer_ = window.setInterval(() => this.tick_(), CHECK_MS);
  }

  stop() {
    if (!this.timer_) {
      return;
    }
    window.clearInterval(this.timer_);
    this.timer_ = 0;
  }

  setPolicy(minutes: number, exceptions: string[], memoryLimitGb: number) {
    const idleMs = Math.max(minutes, 0) * 60 * 1000;
    if (idleMs && !this.idleMs_) {
      this.seen_.clear();
    }
    this.idleMs_ = idleMs;
    this.exceptions_ = exceptions;
    this.limitMb_ = Math.max(memoryLimitGb, 0) * MB_PER_GB;
  }

  touch(id: string) {
    if (id) {
      this.seen_.set(id, Date.now());
    }
  }

  forget(id: string) {
    this.seen_.delete(id);
  }

  private async tick_() {
    const now = Date.now();
    const slept: Array<Promise<void>> = [];
    for (const {id, url} of this.host_.candidates()) {
      const seen = this.seen_.get(id);
      if (seen === undefined || isSleepException(url, this.exceptions_)) {
        this.seen_.set(id, now);
        continue;
      }
      if (this.idleMs_ && now - seen >= this.idleMs_) {
        this.seen_.set(id, now);
        slept.push(this.host_.sleep(id));
      }
    }
    await Promise.all(slept);
    await this.relieve_();
  }

  private async relieve_() {
    if (!this.limitMb_ || this.relieving_) {
      return;
    }
    this.relieving_ = true;
    try {
      const tried = new Set<string>();
      while (await this.host_.memoryUse() > this.limitMb_) {
        const id = this.longestIdle_(tried);
        if (!id) {
          return;
        }
        tried.add(id);
        await this.host_.sleep(id);
        await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
      }
    } finally {
      this.relieving_ = false;
    }
  }

  private longestIdle_(tried: Set<string>): string {
    const cutoff = Date.now() - PRESSURE_IDLE_MS;
    let longest = '';
    let oldest = cutoff;
    for (const {id, url} of this.host_.candidates()) {
      const seen = this.seen_.get(id);
      if (seen === undefined || seen > oldest || tried.has(id) ||
          isSleepException(url, this.exceptions_)) {
        continue;
      }
      longest = id;
      oldest = seen;
    }
    return longest;
  }
}
