import type {Rect} from 'chrome://resources/mojo/ui/gfx/geometry/mojom/geometry.mojom-webui.js';

import type {TabWebviewElement} from '../webview.js';
import {WebviewElement} from '../webview.js';

import type {SplitPanes} from './split_panes.js';

export interface DockedDevToolsHost {
  shadowRoot: ShadowRoot|null;
  activeWebview?: TabWebviewElement;
  splitPanes: SplitPanes;
}

export class DockedDevTools {
  private host: DockedDevToolsHost;
  private webview?: WebviewElement;
  private guestId: string = '';
  private inspected?: TabWebviewElement;
  private boundsKey: string = '';
  private bounds?: Rect;
  private hideInspected: boolean = false;
  private resizeReleaseTimer: number = 0;

  constructor(host: DockedDevToolsHost) {
    this.host = host;
  }

  async show(guestId: string, inspectedBounds: Rect, hideInspected: boolean) {
    if (this.guestId !== guestId) {
      this.close();
      const webview = new WebviewElement();
      this.webview = webview;
      this.guestId = guestId;
      this.host.shadowRoot!.appendChild(webview);
      await webview.updateComplete;
      webview.attachGuest(guestId);
    }
    const boundsKey = [
      inspectedBounds.x,
      inspectedBounds.y,
      inspectedBounds.width,
      inspectedBounds.height,
      hideInspected,
    ].join(':');
    const resizing = this.boundsKey !== '' && this.boundsKey !== boundsKey;
    this.boundsKey = boundsKey;
    this.layOutInspectedContents(inspectedBounds, hideInspected);
    if (resizing) {
      this.holdResizeSurface();
    }
  }

  relayout() {
    if (this.bounds && this.inspected &&
        this.inspected === this.host.activeWebview) {
      this.layOutInspectedContents(this.bounds, this.hideInspected);
    }
  }

  close() {
    window.clearTimeout(this.resizeReleaseTimer);
    this.resizeReleaseTimer = 0;
    this.boundsKey = '';
    this.bounds = undefined;
    if (this.webview) {
      this.webview.remove();
      this.webview = undefined;
      this.guestId = '';
    }
    if (this.inspected) {
      this.release(this.inspected);
      this.inspected = undefined;
    }
  }

  forget(webview: TabWebviewElement) {
    if (this.inspected === webview) {
      this.inspected = undefined;
    }
  }

  private release(webview: TabWebviewElement) {
    webview.classList.remove('docked', 'hiddenByDevtools');
    webview.removeAttribute('style');
  }

  private holdResizeSurface() {
    const inspected = this.inspected;
    if (!inspected) {
      return;
    }
    window.clearTimeout(this.resizeReleaseTimer);
    inspected.style.pointerEvents = 'none';
    this.resizeReleaseTimer = window.setTimeout(() => {
      inspected.style.pointerEvents = '';
      this.resizeReleaseTimer = 0;
    }, 750);
  }

  private layOutInspectedContents(bounds: Rect, hideInspected: boolean) {
    const webview = this.host.activeWebview;
    if (!webview) {
      return;
    }
    if (this.inspected && this.inspected !== webview) {
      this.release(this.inspected);
    }
    this.inspected = webview;
    this.bounds = bounds;
    this.hideInspected = hideInspected;
    if (this.webview) {
      this.webview.dataset['side'] = this.host.splitPanes.sideOf(webview);
    }
    webview.classList.add('docked');
    webview.classList.toggle('hiddenByDevtools', hideInspected);

    const {x, width, height} = this.host.splitPanes.boundsOf(webview);
    if (bounds.width <= 0 && bounds.height <= 0 && !hideInspected) {
      webview.style.left = `${x}px`;
      webview.style.top = '0';
      webview.style.width = `${width}px`;
      webview.style.height = '100%';
      return;
    }
    webview.style.left = `${x + Math.min(bounds.x, width)}px`;
    webview.style.top = `${Math.min(bounds.y, height)}px`;
    webview.style.width = `${Math.min(bounds.width, width)}px`;
    webview.style.height = `${Math.min(bounds.height, height)}px`;
  }
}
