import type {TabWebviewElement} from '../webview.js';

import {containsPoint} from './favorites.js';
import type {SplitLayout, SplitSide} from './split_views.js';
import {clampRatio} from './split_views.js';

const GAP = 6;
const KEY_STEP = 0.02;
const RATIO_PROPERTY = '--rail-split-ratio';

export interface SplitPanesHost extends HTMLElement {
  webviewFor(tabId: string): TabWebviewElement|undefined;
}

export interface PaneBounds {
  x: number;
  width: number;
  height: number;
}

export class SplitPanes {
  private layout_: SplitLayout|null = null;
  private ratio_ = 0.5;
  private divider_: HTMLElement|null = null;

  constructor(
      private host_: SplitPanesHost, private onLayout_: () => void) {}

  show(layout: SplitLayout|null) {
    this.layout_ = layout;
    this.apply();
  }

  apply() {
    for (const pane of this.host_.shadowRoot!.querySelectorAll<HTMLElement>(
             'cr-tab-webview[data-side]')) {
      delete pane.dataset['side'];
    }
    const left = this.host_.webviewFor(this.layout_?.left ?? '');
    const right = this.host_.webviewFor(this.layout_?.right ?? '');
    const shown = !!left && !!right;
    if (shown) {
      left.dataset['side'] = 'left';
      right.dataset['side'] = 'right';
      this.setRatio_(this.layout_!.ratio);
      this.ensureDivider_();
    }
    this.host_.toggleAttribute('split', shown);
    this.onLayout_();
  }

  sideOf(webview: HTMLElement|undefined): string {
    return webview?.dataset['side'] ?? '';
  }

  boundsOf(webview: HTMLElement): PaneBounds {
    const width = this.host_.offsetWidth;
    const height = this.host_.offsetHeight;
    const side = this.sideOf(webview);
    if (!side || this.host_.hasAttribute('solo')) {
      return {x: 0, width, height};
    }
    const divide = width * this.ratio_;
    return side === 'left' ?
        {x: 0, width: divide - GAP / 2, height} :
        {x: divide + GAP / 2, width: width - divide - GAP / 2, height};
  }

  private setRatio_(ratio: number) {
    this.ratio_ = clampRatio(ratio);
    this.host_.style.setProperty(RATIO_PROPERTY, String(this.ratio_));
    this.divider_?.setAttribute(
        'aria-valuenow', String(Math.round(this.ratio_ * 100)));
  }

  private commit_() {
    this.host_.dispatchEvent(new CustomEvent(
        'split-ratio-changed',
        {bubbles: true, composed: true, detail: {ratio: this.ratio_}}));
  }

  private ensureDivider_() {
    if (this.divider_) {
      return;
    }
    const divider = document.createElement('div');
    divider.id = 'splitDivider';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-orientation', 'vertical');
    divider.setAttribute('aria-label', 'Resize split view');
    divider.addEventListener('pointerdown', e => this.startResize_(e));
    divider.addEventListener('keydown', e => this.onKeydown_(e));
    divider.addEventListener('dblclick', () => {
      this.setRatio_(0.5);
      this.commit_();
    });
    this.divider_ = divider;
    this.host_.shadowRoot!.appendChild(divider);
    this.setRatio_(this.ratio_);
  }

  private startResize_(e: PointerEvent) {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    const divider = this.divider_!;
    const grab = e.clientX - divider.getBoundingClientRect().left - GAP / 2;
    const onMove = (move: PointerEvent) => {
      const bounds = this.host_.getBoundingClientRect();
      this.setRatio_((move.clientX - grab - bounds.left) / bounds.width);
    };
    divider.setPointerCapture(e.pointerId);
    this.host_.toggleAttribute('split-resizing', true);
    divider.addEventListener('pointermove', onMove);
    divider.addEventListener('lostpointercapture', () => {
      divider.removeEventListener('pointermove', onMove);
      this.host_.toggleAttribute('split-resizing', false);
      this.commit_();
    }, {once: true});
  }

  private onKeydown_(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -KEY_STEP :
        e.key === 'ArrowRight'         ? KEY_STEP :
                                         0;
    if (step) {
      e.preventDefault();
      this.setRatio_(this.ratio_ + step);
      this.commit_();
    }
  }
}

export class SplitDropZone {
  constructor(private region_: HTMLElement, private hint_: HTMLElement) {}

  sideAt(x: number, y: number): SplitSide|'' {
    const rect = this.region_.getBoundingClientRect();
    if (!containsPoint(rect, x, y)) {
      return '';
    }
    return x < rect.left + rect.width / 2 ? 'left' : 'right';
  }

  show(side: SplitSide|'') {
    this.hint_.dataset['side'] = side;
  }
}
