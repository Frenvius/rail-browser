import {setTimeout as sleep} from 'node:timers/promises';

import {closeTab, openTab, readWindows, selectSpace, type ShellWindow, waitForLoad, wakeTab} from '~/shell';
import {formatSleepingPages, SleepingIds, sleepingPages} from '~/sleeping';
import {formatSpaces, hasPageRows, labelPageRows, labelStructuredPages, mergeWindows, resolveSpace, type Space, type SpaceMap} from '~/spaces';
import {isAllowedUrl, logger, type McpPage, type ToolResult, type Upstream} from '~/upstream';

export type ToolArgs = Record<string, unknown>;

export interface Tool {
  name: string;
  inputSchema: {properties?: Record<string, unknown>, [key: string]: unknown};
  [key: string]: unknown;
}

export interface PageView {
  only?: Space;
  sleeping: boolean;
}

export type Route = {answer: ToolResult}|{forward: ToolArgs, view?: PageView};

const PAGE_LOOKUP_ATTEMPTS = 25;
const WAKE_LOOKUP_ATTEMPTS = 75;
const PAGE_LOOKUP_INTERVAL_MS = 200;
const NAVIGATED = 'Successfully navigated to ';

const LIST_SPACES: Tool = {
  name: 'list_spaces',
  description: 'Get a list of spaces in the browser. A space groups tabs ' +
      'and can have its own profile, with separate cookies and logins.',
  inputSchema: {
    type: 'object',
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    properties: {},
    additionalProperties: false,
  },
  annotations: {category: 'navigation', readOnlyHint: true},
};

const SELECT_SPACE: Tool = {
  name: 'select_space',
  description: 'Switch the browser window to a space. The space comes into ' +
      'view with its last active tab. The page selected for future tool ' +
      'calls stays the same.',
  inputSchema: {
    type: 'object',
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    properties: {
      space: {
        type: 'string',
        description: 'The space to switch to, given by id or name. Call ' +
            `${LIST_SPACES.name} to get available spaces.`,
      },
    },
    required: ['space'],
    additionalProperties: false,
  },
  annotations: {category: 'navigation', readOnlyHint: false},
};

const SPACE_PARAMS: Record<string, string> = {
  list_pages: 'Only list pages in this space, given by id or name. Call ' +
      `${LIST_SPACES.name} to get available spaces.`,
  new_page: 'Open the page in this space, given by id or name, with the ' +
      'cookies and logins of that space. Without it the page opens in the ' +
      `active space. Call ${LIST_SPACES.name} to get available spaces.`,
};

export function failure(error: unknown): ToolResult {
  const text = error instanceof Error ? error.message : String(error);
  return {content: [{type: 'text', text}], isError: true};
}

function spaceQuery(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('space: expected a space id or name.');
  }
  return value;
}

function firstLine(result: ToolResult): string {
  const text = result.content.find(item => item.text)?.text ?? '';
  return text.split('\n', 1)[0] ?? '';
}

function selectedPage(upstream: Upstream): McpPage|undefined {
  try {
    return upstream.context.getSelectedMcpPage();
  } catch {
    return undefined;
  }
}

function appendText(result: ToolResult, text: string): ToolResult {
  const last = result.content.findLastIndex(item => item.text);
  if (last < 0) {
    return {...result, content: [...result.content, {type: 'text', text}]};
  }
  const content = result.content.map(
      (item, index) =>
          index === last ? {...item, text: `${item.text}\n${text}`} : item);
  return {...result, content};
}

export class RailTools {
  private readonly sleepingIds = new SleepingIds();
  private readonly waking = new Map<string, Promise<McpPage>>();
  private pagesListed = false;

  constructor(private readonly upstream: Upstream) {}

  extend(tools: Tool[]): Tool[] {
    const extended = tools.map(tool => {
      const description = SPACE_PARAMS[tool.name];
      if (!description) {
        return tool;
      }
      const properties =
          {...tool.inputSchema.properties, space: {type: 'string', description}};
      return {...tool, inputSchema: {...tool.inputSchema, properties}};
    });
    return [...extended, LIST_SPACES, SELECT_SPACE];
  }

  async route(name: string, args: ToolArgs): Promise<Route> {
    if (name === LIST_SPACES.name) {
      return {answer: await this.listSpaces()};
    }
    const {space, ...rest} = args;
    if (name === SELECT_SPACE.name) {
      return {answer: await this.selectSpace(spaceQuery(space))};
    }
    if (args.pageId !== undefined && !this.pagesListed) {
      throw new Error(
          'Page ids are only valid within one connection, and this one is ' +
          'new. Call list_pages and use the ids it returns.');
    }
    const sleeper = this.sleepingIds.keyOf(args.pageId);
    if (sleeper !== undefined) {
      return this.routeToSleeper(name, args, sleeper);
    }
    if (name === 'list_pages') {
      const only = space === undefined ?
          undefined :
          this.resolve(await this.windows(), spaceQuery(space));
      return {forward: rest, view: {only, sleeping: true}};
    }
    if (name === 'new_page' && space !== undefined) {
      return {answer: await this.openPage(spaceQuery(space), rest)};
    }
    return {forward: args};
  }

  async decorate(
      result: ToolResult, {only, sleeping}: PageView = {sleeping: false}):
      Promise<ToolResult> {
    const listsSleeping = sleeping && !result.isError;
    const listsPages =
        result.content.some(item => item.text && hasPageRows(item.text));
    if (!listsSleeping && !listsPages) {
      return result;
    }
    this.pagesListed = true;
    try {
      const map = await this.spaceMap();
      const labelled = this.labelPages(result, map, only);
      return listsSleeping ? this.addSleeping(labelled, map, only) : labelled;
    } catch (error) {
      if (only) {
        return failure(error);
      }
      logger?.('Failed to label pages with their spaces', error);
      return result;
    }
  }

  private async windows(): Promise<ShellWindow[]> {
    const windows = await readWindows(this.upstream.context);
    if (!windows.length) {
      throw new Error(
          'No Rail window exposes its spaces on this browser connection. ' +
          'Spaces need a Rail build with space automation.');
    }
    return windows;
  }

  private resolve(windows: ShellWindow[], query: string): Space {
    const {spaces} = mergeWindows(windows.map(window => window.state));
    return resolveSpace(spaces, query);
  }

  private async spaceMap(): Promise<SpaceMap> {
    const windows = await readWindows(this.upstream.context);
    return mergeWindows(windows.map(window => window.state));
  }

  private labelPages(result: ToolResult, map: SpaceMap, only?: Space):
      ToolResult {
    const targetOfPage = new Map(
        this.upstream.context.getPages().map(page => [page.id, page.targetId]));
    const spaceOfPage = (pageId: number) =>
        map.spaceOfTarget.get(targetOfPage.get(pageId) ?? '');
    const content = result.content.map(
        item => item.text ?
            {...item, text: labelPageRows(item.text, spaceOfPage, only)} :
            item);
    const pages = result.structuredContent?.pages;
    if (!Array.isArray(pages)) {
      return {...result, content};
    }
    const structuredContent = {
      ...result.structuredContent,
      pages: labelStructuredPages(pages, spaceOfPage, only),
    };
    return {...result, content, structuredContent};
  }

  private addSleeping(result: ToolResult, map: SpaceMap, only?: Space):
      ToolResult {
    const {categoryExtensions} = this.upstream.args;
    const tabs = map.sleeping.filter(
        tab => (!only || tab.space.id === only.id) &&
            isAllowedUrl(tab.url, {categoryExtensions}));
    if (!tabs.length) {
      return result;
    }
    const pages = sleepingPages(tabs, this.sleepingIds);
    const listed = appendText(result, formatSleepingPages(pages));
    if (!result.structuredContent) {
      return listed;
    }
    const structuredContent = {
      ...result.structuredContent,
      sleepingPages: pages,
    };
    return {...listed, structuredContent};
  }

  private async routeToSleeper(name: string, args: ToolArgs, key: string):
      Promise<Route> {
    if (name === 'close_page') {
      const windows = await this.windows();
      const window = windows.find(
          ({state}) => state.sleeping.some(tab => tab.key === key));
      if (window) {
        return {answer: await this.closeSleeper(window, key)};
      }
    }
    const page = await this.wake(key);
    return {forward: {...args, pageId: page.id}};
  }

  private async closeSleeper(window: ShellWindow, key: string):
      Promise<ToolResult> {
    if (!await closeTab(this.upstream.context, window, key)) {
      throw new Error(
          'This is a pinned tab that is already unloaded. Rail keeps its row.');
    }
    return {content: [{type: 'text', text: 'Closed the sleeping page.'}]};
  }

  private wake(key: string): Promise<McpPage> {
    const pending = this.waking.get(key);
    if (pending) {
      return pending;
    }
    const waking =
        this.loadSleeper(key).finally(() => this.waking.delete(key));
    this.waking.set(key, waking);
    return waking;
  }

  private async loadSleeper(key: string): Promise<McpPage> {
    const {context} = this.upstream;
    const targetId = await wakeTab(context, await this.windows(), key);
    if (!targetId) {
      throw new Error(
          'That sleeping page is gone. Call list_pages to get current pages.');
    }
    const page = await this.pageOfTarget(targetId, WAKE_LOOKUP_ATTEMPTS);
    await waitForLoad(context, targetId);
    return page;
  }

  private async listSpaces(report?: string): Promise<ToolResult> {
    const windows = await this.windows();
    const {spaces} = mergeWindows(windows.map(window => window.state));
    const listing = formatSpaces(spaces);
    const text = report ? `${report}\n${listing}` : listing;
    const result: ToolResult = {content: [{type: 'text', text}]};
    if (this.upstream.args.experimentalStructuredContent) {
      result.structuredContent = {spaces};
    }
    return result;
  }

  private async selectSpace(query: string): Promise<ToolResult> {
    const windows = await this.windows();
    const space = this.resolve(windows, query);
    const window = this.windowOfSelectedPage(windows);
    if (!await selectSpace(this.upstream.context, window, space.id)) {
      throw new Error(`Rail could not switch to space "${space.name}".`);
    }
    return this.listSpaces(`Switched to space "${space.name}".`);
  }

  private windowOfSelectedPage(windows: ShellWindow[]): ShellWindow {
    const targetId = selectedPage(this.upstream)?.targetId;
    return windows.find(
               window =>
                   window.state.tabs.some(tab => tab.targetId === targetId)) ??
        windows[0]!;
  }

  private async openPage(query: string, args: ToolArgs): Promise<ToolResult> {
    if (args.isolatedContext !== undefined) {
      throw new Error(
          'space and isolatedContext cannot be combined. A space uses the ' +
          'cookies of its profile, an isolated context starts with none.');
    }
    const {server, context} = this.upstream;
    const windows = await this.windows();
    const space = this.resolve(windows, query);
    const window = windows.find(
                       candidate => candidate.state.spaces.some(
                           shown => shown.id === space.id && shown.active)) ??
        windows[0]!;
    const previous = selectedPage(this.upstream);
    const targetId = await openTab(context, window, space.id);
    if (!targetId) {
      throw new Error(`Rail could not open a tab in space "${space.name}".`);
    }
    const page = await this.pageOfTarget(targetId);
    const selected = await server.callTool('select_page', {
      pageId: page.id,
      bringToFront: space.active && args.background !== true,
    });
    if (selected.isError) {
      return selected;
    }
    const navigated = await server.callTool('navigate_page', {
      ...(this.upstream.args.pageIdRouting ? {pageId: page.id} : {}),
      type: 'url',
      url: args.url,
      ...(args.timeout === undefined ? {} : {timeout: args.timeout}),
    });
    const report = firstLine(navigated);
    if (!navigated.isError && report.startsWith(NAVIGATED)) {
      return navigated;
    }
    await this.discard(page, previous);
    return navigated.isError ? navigated : failure(report);
  }

  private async pageOfTarget(
      targetId: string, attempts = PAGE_LOOKUP_ATTEMPTS): Promise<McpPage> {
    const {server, context} = this.upstream;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await server.callTool('list_pages');
      const page = context.getPages().find(
          candidate => candidate.targetId === targetId);
      if (page) {
        return page;
      }
      await sleep(PAGE_LOOKUP_INTERVAL_MS);
    }
    throw new Error('The tab did not show up as a page.');
  }

  private async discard(page: McpPage, previous: McpPage|undefined) {
    const {server} = this.upstream;
    const closed = await server.callTool('close_page', {pageId: page.id});
    if (closed.isError) {
      logger?.('Failed to close the tab of a failed navigation', closed);
    }
    if (!previous) {
      return;
    }
    const restored =
        await server.callTool('select_page', {pageId: previous.id});
    if (restored.isError) {
      logger?.('Failed to restore the selected page', restored);
    }
  }
}
