import {expect, test} from 'bun:test';

import {formatSleepingPages, SleepingIds, sleepingPages} from '~/sleeping';
import type {SleepingTab, Space} from '~/spaces';

const HOME: Space = {
  id: 'home-id',
  name: 'Home',
  profile: 'Second',
  active: false,
  tabs: 0,
  sleeping: 2,
};

const MAIL: SleepingTab =
    {key: 'mail', title: 'Inbox\n(3)', url: 'https://mail.example/', space: HOME};
const DOCS: SleepingTab =
    {key: 'docs', title: 'Docs', url: 'https://docs.example/', space: HOME};

test('a sleeping tab keeps its id across listings', () => {
  const ids = new SleepingIds();
  const [mail, docs] = sleepingPages([MAIL, DOCS], ids);
  expect(sleepingPages([DOCS], ids)[0]?.id).toBe(docs!.id);
  expect(ids.keyOf(mail!.id)).toBe('mail');
  expect(ids.keyOf(docs!.id)).toBe('docs');
});

test('page ids of loaded tabs and other values name no sleeping tab', () => {
  const ids = new SleepingIds();
  const id = ids.idOf('mail');
  for (const value of [1, id + 1, 0, 1.5, String(id), undefined]) {
    expect(ids.keyOf(value)).toBeUndefined();
  }
});

test('sleeping rows read like page rows and stay on one line', () => {
  const ids = new SleepingIds();
  const id = ids.idOf('mail');
  expect(formatSleepingPages(sleepingPages([MAIL], ids)).split('\n')).toEqual([
    '## Sleeping pages',
    'Not loaded. Passing one of these ids as pageId loads that page.',
    `${id}: Inbox (3) (https://mail.example/) space=Home`,
  ]);
});
