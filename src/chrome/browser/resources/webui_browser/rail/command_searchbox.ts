import {WebuiBrowserSearchboxElement} from '../webui_browser_searchbox.js';

export class RailCommandSearchboxElement extends WebuiBrowserSearchboxElement {
  static override get is() {
    return 'rail-command-searchbox';
  }

  constructor() {
    super();
    this.unboundedSupported_ = false;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'rail-command-searchbox': RailCommandSearchboxElement;
  }
}

customElements.define(
    RailCommandSearchboxElement.is, RailCommandSearchboxElement);
