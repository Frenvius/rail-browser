import {browserProxyFactory} from '../browser.mojom-webui.js';

import type {LibrarySection} from './library.js';
import {adoptMiniWindow} from './mini_window.js';
import {archivedTabs} from './tab_archive.js';
import type {TabCommand, TabMenuTarget} from './tab_menu.js';
import {isWebUrl} from './tab_menu.js';
import {shortcut} from './shortcut.js';

export interface CommandBarHost {
  activeTab(): TabMenuTarget|null;
  goBack(): void;
  goForward(): void;
  newSpace(): void;
  openLibrary(section: LibrarySection): void;
  openUrl(url: string): void;
  reload(): void;
  reopenClosedTab(): void;
  runTabCommand(command: TabCommand, target: TabMenuTarget): void;
  selectSpaceAt(index: number): void;
  selectTabAt(index: number): void;
  stepSpace(delta: number): void;
  stepTab(delta: number): void;
  toggleSidebar(): void;
}

export interface Command {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  enabled?: (tab: TabMenuTarget|null) => boolean;
  run: (host: CommandBarHost) => void;
}

export interface CommandBarRow {
  id: string;
  kind: 'command'|'tab';
  title: string;
  hint: string;
  favicon: string;
}

const hasTab = (tab: TabMenuTarget|null) => tab !== null;

function onActiveTab(command: TabCommand) {
  return (host: CommandBarHost) => {
    const target = host.activeTab();
    if (target) {
      host.runTabCommand(command, target);
    }
  };
}

function page(label: string, keywords: string, url: string): Command {
  return {id: url, label, hint: url, keywords, run: host => host.openUrl(url)};
}

const commands: Command[] = [
  {
    id: 'close-tab',
    label: 'Close Tab',
    hint: 'Ctrl+W',
    keywords: 'quit',
    enabled: hasTab,
    run: onActiveTab('close'),
  },
  {
    id: 'reopen-tab',
    label: 'Reopen Closed Tab',
    hint: 'Ctrl+Shift+T',
    keywords: 'restore undo',
    run: host => host.reopenClosedTab(),
  },
  {
    id: 'duplicate-tab',
    label: 'Duplicate Tab',
    hint: '',
    keywords: 'clone copy',
    enabled: hasTab,
    run: onActiveTab('duplicate'),
  },
  {
    id: 'rename-tab',
    label: 'Rename Tab',
    hint: '',
    keywords: 'title label name',
    enabled: tab => tab !== null && !tab.favorite,
    run: onActiveTab('rename'),
  },
  {
    id: 'reset-tab-name',
    label: 'Reset Tab Name',
    hint: '',
    keywords: 'title label original',
    enabled: tab => tab?.named === true,
    run: onActiveTab('reset-name'),
  },
  {
    id: 'new-tab-below',
    label: 'New Tab Below',
    hint: '',
    keywords: 'insert adjacent after',
    enabled: hasTab,
    run: onActiveTab('new-tab-below'),
  },
  {
    id: 'new-window',
    label: 'Move Tab to New Window',
    hint: '',
    keywords: 'detach split out',
    enabled: tab => tab?.hasOthers === true,
    run: onActiveTab('new-window'),
  },
  {
    id: 'mini-window',
    label: 'Move Tab to Mini Window',
    hint: 'Ctrl+Alt+M',
    keywords: 'little small popup float',
    enabled: hasTab,
    run: onActiveTab('mini-window'),
  },
  {
    id: 'split-tab',
    label: 'New Tab in Split View',
    hint: 'Ctrl+Alt+S',
    keywords: 'side by side screen divide pane',
    enabled: tab => tab !== null && !tab.split,
    run: onActiveTab('split'),
  },
  {
    id: 'swap-split',
    label: 'Swap Split Sides',
    hint: '',
    keywords: 'side by side screen pane flip',
    enabled: tab => tab?.split === true,
    run: onActiveTab('swap-split'),
  },
  {
    id: 'close-split',
    label: 'Close Split View',
    hint: 'Ctrl+Alt+S',
    keywords: 'side by side screen unsplit single pane',
    enabled: tab => tab?.split === true,
    run: onActiveTab('close-split'),
  },
  {
    id: 'adopt-mini-window',
    label: 'Move Tab Back to Rail',
    hint: 'Ctrl+O',
    keywords: 'adopt promote mini little restore',
    run: () => adoptMiniWindow(),
  },
  {
    id: 'route-to-space',
    label: 'Always Open Site in This Space',
    hint: '',
    keywords: 'air traffic control route links rule',
    enabled: tab => tab !== null && isWebUrl(tab.url),
    run: onActiveTab('route-to-space'),
  },
  {
    id: 'pin-tab',
    label: 'Pin Tab',
    hint: 'Ctrl+D',
    keywords: 'keep stick',
    enabled: tab => tab !== null && !tab.pinned,
    run: onActiveTab('pin'),
  },
  {
    id: 'unpin-tab',
    label: 'Unpin Tab',
    hint: 'Ctrl+D',
    keywords: 'release',
    enabled: tab => tab?.pinned === true,
    run: onActiveTab('unpin'),
  },
  {
    id: 'toggle-favorite',
    label: 'Toggle Favorite',
    hint: '',
    keywords: 'favorites essentials global',
    enabled: hasTab,
    run: onActiveTab('favorite'),
  },
  {
    id: 'close-others',
    label: 'Close Other Tabs',
    hint: '',
    keywords: 'rest remaining',
    enabled: tab => tab?.hasOthers === true,
    run: onActiveTab('close-others'),
  },
  {
    id: 'close-right',
    label: 'Close Tabs to the Right',
    hint: '',
    keywords: 'after below',
    enabled: tab => tab?.hasRight === true,
    run: onActiveTab('close-right'),
  },
  {
    id: 'copy-link',
    label: 'Copy Link',
    hint: '',
    keywords: 'url address share',
    enabled: hasTab,
    run: onActiveTab('copy-link'),
  },
  {
    id: 'reload',
    label: 'Reload Page',
    hint: 'Ctrl+R',
    keywords: 'refresh',
    enabled: hasTab,
    run: host => host.reload(),
  },
  {
    id: 'back',
    label: 'Go Back',
    hint: 'Alt+Left',
    keywords: 'previous history',
    enabled: hasTab,
    run: host => host.goBack(),
  },
  {
    id: 'forward',
    label: 'Go Forward',
    hint: 'Alt+Right',
    keywords: 'next history',
    enabled: hasTab,
    run: host => host.goForward(),
  },
  {
    id: 'next-tab',
    label: 'Next Tab',
    hint: 'Ctrl+Tab',
    keywords: 'switch cycle',
    run: host => host.stepTab(1),
  },
  {
    id: 'previous-tab',
    label: 'Previous Tab',
    hint: 'Ctrl+Shift+Tab',
    keywords: 'switch cycle',
    run: host => host.stepTab(-1),
  },
  {
    id: 'new-space',
    label: 'New Space',
    hint: 'Ctrl+Alt+N',
    keywords: 'workspace context group',
    run: host => host.newSpace(),
  },
  {
    id: 'next-space',
    label: 'Next Space',
    hint: 'Ctrl+Alt+Right',
    keywords: 'workspace switch',
    run: host => host.stepSpace(1),
  },
  {
    id: 'previous-space',
    label: 'Previous Space',
    hint: 'Ctrl+Alt+Left',
    keywords: 'workspace switch',
    run: host => host.stepSpace(-1),
  },
  {
    id: 'toggle-sidebar',
    label: 'Toggle Sidebar',
    hint: 'Ctrl+S',
    keywords: 'hide show collapse expand rail',
    run: host => host.toggleSidebar(),
  },
  {
    id: 'settings',
    label: 'Settings',
    hint: 'Ctrl+,',
    keywords: 'preferences options config profiles',
    run: () => browserProxyFactory.getInstance().handler.openRailSettings(),
  },
  {
    id: 'import-browser',
    label: 'Import from another browser',
    hint: '',
    keywords: 'arc chrome edge brave vivaldi opera migrate move bring spaces favorites passwords history profiles',
    run: () => browserProxyFactory.getInstance().handler.openRailImport(),
  },
  {
    id: 'show-downloads',
    label: 'Downloads',
    hint: 'Ctrl+J',
    keywords: 'files saved library',
    run: host => host.openLibrary('downloads'),
  },
  {
    id: 'show-archive',
    label: 'Archived Tabs',
    hint: '',
    keywords: 'archive closed restore library',
    run: host => host.openLibrary('archive'),
  },
  {
    id: 'clear-archive',
    label: 'Clear Archive',
    hint: '',
    keywords: 'archived tabs remove delete empty library',
    run: () => archivedTabs().clear(),
  },
  {
    id: 'show-spaces',
    label: 'All Spaces',
    hint: '',
    keywords: 'workspace library manage',
    run: host => host.openLibrary('spaces'),
  },
  page('History', 'visited recent', 'chrome://history'),
  page('Downloads Page', 'files saved', 'chrome://downloads'),
  page('Extensions', 'addons plugins', 'chrome://extensions'),
  {
    id: 'browser-automation',
    label: 'Browser Automation',
    hint: '',
    keywords: 'mcp agents remote debugging devtools',
    run: () => browserProxyFactory.getInstance().handler.openRailSettings(),
  },
];

export const COMMANDS: Command[] =
    commands.map(command => ({...command, hint: shortcut(command.hint)}));

export function matchCommands(
    query: string, tab: TabMenuTarget|null): CommandBarRow[] {
  // A single letter matches nearly every label, which buries the tab rows
  // under commands the user was not reaching for.
  if (query.length < 2) {
    return [];
  }
  return COMMANDS
      .filter(
          command => (!command.enabled || command.enabled(tab)) &&
              (command.label.toLowerCase().includes(query) ||
               command.keywords.includes(query)))
      .map(command => ({
             id: command.id,
             kind: 'command' as const,
             title: command.label,
             hint: command.hint,
             favicon: '',
           }));
}

const SELECT_TAB = 'select-tab:';
const SELECT_SPACE = 'select-space:';
const TOGGLE_PIN = 'toggle-pin';
const TOGGLE_SPLIT = 'toggle-split';

function ordinal(id: string, prefix: string): number {
  const which = id.slice(prefix.length);
  return which === 'last' ? -1 : Number(which);
}

export function runCommand(id: string, host: CommandBarHost) {
  if (id.startsWith(SELECT_TAB)) {
    host.selectTabAt(ordinal(id, SELECT_TAB));
    return;
  }
  if (id.startsWith(SELECT_SPACE)) {
    host.selectSpaceAt(ordinal(id, SELECT_SPACE));
    return;
  }
  if (id === TOGGLE_PIN) {
    const target = host.activeTab();
    if (target) {
      host.runTabCommand(target.pinned ? 'unpin' : 'pin', target);
    }
    return;
  }
  if (id === TOGGLE_SPLIT) {
    const target = host.activeTab();
    if (target) {
      host.runTabCommand(target.split ? 'close-split' : 'split', target);
    }
    return;
  }
  COMMANDS.find(command => command.id === id)?.run(host);
}
