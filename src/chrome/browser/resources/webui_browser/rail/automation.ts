import {browserProxyFactory} from '../browser.mojom-webui.js';

import {favoritesProfile, isFavorites} from './pinned_tabs.js';
import type {PinnedEntry, PinnedTabs} from './pinned_tabs.js';
import type {Spaces} from './spaces.js';

export interface AutomationSpace {
  id: string;
  name: string;
  profile: string;
  active: boolean;
  dormant: number;
}

export interface AutomationTab {
  targetId: string;
  space: string;
}

export interface AutomationSleeper {
  key: string;
  space: string;
  title: string;
  url: string;
}

export interface AutomationHost {
  refresh(): void;
  select(spaceId: string): void;
  close(id: string): void;
}

export class Automation {
  constructor(
      private readonly spaces_: Spaces,
      private readonly pinnedTabs_: PinnedTabs,
      private readonly host_: AutomationHost) {}

  spaces(): AutomationSpace[] {
    const sleeping = this.sleeping();
    return this.spaces_.all.map(space => ({
      id: space.id,
      name: space.name,
      profile: this.spaces_.profileName(space.profile),
      active: space.id === this.spaces_.activeId,
      dormant: sleeping.filter(tab => tab.space === space.id).length,
    }));
  }

  tabs(): Promise<AutomationTab[]> {
    const rows = this.spaces_.all.flatMap(
        space => this.spaces_.rowsIn(space.id).filter(
            row => row.tabId && !row.asleep));
    return Promise.all(rows.map(async row => ({
      targetId: await this.targetOf_(row.tabId),
      space: row.space,
    })));
  }

  sleeping(): AutomationSleeper[] {
    const rows = this.spaces_.all.flatMap(
        space => this.spaces_.rowsIn(space.id).filter(
            row => row.tabId ? row.asleep : !row.remote && !row.pending));
    const pins = this.pinnedTabs_.entries.filter(
        entry => !entry.tabId && !entry.remote);
    return [
      ...pins.map(entry => ({entry, space: this.spaceOfPin_(entry)})),
      ...rows.map(entry => ({entry, space: entry.space})),
    ].map(({entry, space}) => ({
      key: entry.key,
      space,
      title: entry.name || entry.title,
      url: entry.url,
    }));
  }

  async wake(key: string): Promise<string> {
    const pin = this.pinnedTabs_.byKey(key);
    const tabId = pin ? pin.tabId : this.spaces_.rowFor(key)?.tabId;
    if (tabId) {
      if (this.spaces_.isAsleep(tabId)) {
        browserProxyFactory.getInstance().handler.wakeTab(tabId);
      }
      return this.targetOf_(tabId);
    }
    return this.targetOf_(
        pin ? await this.openPin_(pin) : await this.openRow_(key));
  }

  close(key: string): boolean {
    const row = this.spaces_.rowFor(key);
    if (!row || row.remote) {
      return false;
    }
    this.host_.close(row.tabId || row.key);
    return true;
  }

  async open(spaceId: string, url: string): Promise<string> {
    if (!this.spaces_.byId(spaceId)) {
      return '';
    }
    const tabId = await this.create_(spaceId, url);
    this.host_.refresh();
    return this.targetOf_(tabId);
  }

  select(spaceId: string): boolean {
    if (!this.spaces_.byId(spaceId)) {
      return false;
    }
    this.host_.select(spaceId);
    return this.spaces_.activeId === spaceId;
  }

  private spaceOfPin_(entry: PinnedEntry): string {
    if (!isFavorites(entry.space)) {
      return entry.space;
    }
    const sharing = this.spaces_.all.filter(
        space => space.profile === favoritesProfile(entry.space));
    const home = sharing.find(space => space.id === this.spaces_.activeId) ??
        sharing[0];
    return home?.id ?? this.spaces_.activeId;
  }

  private async targetOf_(tabId: string): Promise<string> {
    if (!tabId) {
      return '';
    }
    const {targetId} =
        await browserProxyFactory.getInstance().handler.getTabTargetId(tabId);
    return targetId;
  }

  private async create_(spaceId: string, url: string): Promise<string> {
    this.spaces_.expectTab();
    try {
      const {id} = await browserProxyFactory.getInstance()
                       .handler.createBackgroundTabInProfile(
                           this.spaces_.profileOf(spaceId), url);
      this.spaces_.claim(id ?? '', spaceId);
      return id ?? '';
    } finally {
      this.spaces_.settleTab();
    }
  }

  private async openRow_(key: string): Promise<string> {
    const row = this.spaces_.wake(key);
    if (!row) {
      return '';
    }
    const tabId = await this.create_(row.space, row.url);
    this.spaces_.bind(row.key, tabId);
    this.host_.refresh();
    return tabId;
  }

  private async openPin_(entry: PinnedEntry): Promise<string> {
    if (entry.remote) {
      return '';
    }
    this.spaces_.expectPinnedTab();
    try {
      const tabId = await this.create_(this.spaceOfPin_(entry), entry.url);
      if (tabId) {
        this.pinnedTabs_.attach(entry.key, tabId);
      }
      return tabId;
    } finally {
      this.spaces_.settlePinnedTab();
      this.host_.refresh();
    }
  }
}

declare global {
  interface Window {
    railAutomation?: Automation;
  }
}

export function exposeAutomation(
    spaces: Spaces, pinnedTabs: PinnedTabs, host: AutomationHost) {
  window.railAutomation = new Automation(spaces, pinnedTabs, host);
}
