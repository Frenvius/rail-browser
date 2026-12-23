import type {SleepingTab} from '~/spaces';

export interface SleepingPage {
  id: number;
  title: string;
  url: string;
  space: string;
}

const FIRST_SLEEPING_ID = 100001;

export class SleepingIds {
  private readonly keys: string[] = [];

  idOf(key: string): number {
    const known = this.keys.indexOf(key);
    if (known >= 0) {
      return FIRST_SLEEPING_ID + known;
    }
    return FIRST_SLEEPING_ID + this.keys.push(key) - 1;
  }

  keyOf(pageId: unknown): string|undefined {
    return typeof pageId === 'number' ? this.keys[pageId - FIRST_SLEEPING_ID] :
                                        undefined;
  }
}

export function sleepingPages(
    tabs: SleepingTab[], ids: SleepingIds): SleepingPage[] {
  return tabs.map(({key, title, url, space}) => ({
                    id: ids.idOf(key),
                    title,
                    url,
                    space: space.name,
                  }));
}

export function formatSleepingPages(pages: SleepingPage[]): string {
  const rows = pages.map(
      ({id, title, url, space}) =>
          `${id}: ${title.replace(/\s+/g, ' ')} (${url}) space=${space}`);
  return [
    '## Sleeping pages',
    'Not loaded. Passing one of these ids as pageId loads that page.',
    ...rows,
  ].join('\n');
}
