import type {StoredSplit} from './sidebar_state.js';

export type SplitSide = 'left'|'right';

export interface SplitLayout {
  left: string;
  right: string;
  ratio: number;
}

export interface SplitRow {
  key: string;
  tabId: string;
  space: string;
  shared: boolean;
  stored: boolean;
}

interface SplitHalf {
  key: string;
  tabId: string;
}

interface Split {
  id: string;
  left: SplitHalf;
  right: SplitHalf;
  ratio: number;
}

const DEFAULT_RATIO = 0.5;
const MIN_RATIO = 0.2;

export function clampRatio(ratio: number): number {
  return Number.isFinite(ratio) ?
      Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio)) :
      DEFAULT_RATIO;
}

function holds(half: SplitHalf, id: string): boolean {
  return !!id && (half.tabId === id || half.key === id);
}

function halfOf(row: SplitRow): SplitHalf {
  return {key: row.key, tabId: row.tabId};
}

export class SplitViews {
  private splits_: Split[] = [];

  constructor(
      private resolve_: (id: string) => SplitRow | undefined,
      private onChange_: () => void) {}

  pair(leftId: string, rightId: string): boolean {
    const left = this.resolve_(leftId);
    const right = this.resolve_(rightId);
    if (!left || !right || left.key === right.key) {
      return false;
    }
    this.splits_ = this.splits_.filter(
        split => ![left, right].some(row => this.has_(split, row.key)));
    this.splits_.push({
      id: crypto.randomUUID(),
      left: halfOf(left),
      right: halfOf(right),
      ratio: DEFAULT_RATIO,
    });
    this.onChange_();
    return true;
  }

  end(id: string) {
    const kept = this.splits_.filter(split => !this.has_(split, id));
    if (kept.length !== this.splits_.length) {
      this.splits_ = kept;
      this.onChange_();
    }
  }

  swap(id: string) {
    const split = this.find_(id);
    if (split) {
      [split.left, split.right] = [split.right, split.left];
      split.ratio = 1 - split.ratio;
      this.onChange_();
    }
  }

  setRatio(id: string, ratio: number) {
    const split = this.find_(id);
    const next = clampRatio(ratio);
    if (split && split.ratio !== next) {
      split.ratio = next;
      this.onChange_();
    }
  }

  sideOf(id: string): SplitSide|'' {
    const split = this.find_(id);
    if (!split) {
      return '';
    }
    return holds(split.left, id) ? 'left' : 'right';
  }

  partnerOf(id: string): SplitHalf|undefined {
    const split = this.find_(id);
    if (!split) {
      return undefined;
    }
    return holds(split.left, id) ? split.right : split.left;
  }

  layoutFor(tabId: string): SplitLayout|null {
    const split = this.find_(tabId);
    if (!split?.left.tabId || !split.right.tabId) {
      return null;
    }
    return {
      left: split.left.tabId,
      right: split.right.tabId,
      ratio: split.ratio,
    };
  }

  livePairs(): Array<{left: string, right: string}> {
    return this.splits_
        .filter(split => split.left.tabId && split.right.tabId)
        .map(split => ({left: split.left.tabId, right: split.right.tabId}));
  }

  reconcile() {
    const taken = new Set<string>();
    const kept: Split[] = [];
    let changed = false;
    for (const split of this.splits_) {
      const left = this.current_(split.left);
      const right = this.current_(split.right);
      if (!left || !right || left.key === right.key || taken.has(left.key) ||
          taken.has(right.key) ||
          (left.space !== right.space && !left.shared && !right.shared)) {
        changed = true;
        continue;
      }
      taken.add(left.key);
      taken.add(right.key);
      changed ||= left.key !== split.left.key || right.key !== split.right.key;
      kept.push({...split, left: halfOf(left), right: halfOf(right)});
    }
    this.splits_ = kept;
    if (changed) {
      this.onChange_();
    }
  }

  stored(): StoredSplit[] {
    return this.splits_.filter(split => this.isStored_(split))
        .map(split => ({
               id: split.id,
               left: split.left.key,
               right: split.right.key,
               ratio: split.ratio,
             }));
  }

  restore(stored: StoredSplit[]|undefined) {
    if (!stored) {
      return;
    }
    const previous = new Map(this.splits_.map(split => [split.id, split]));
    const half = (key: string, before: SplitHalf|undefined): SplitHalf =>
        before?.key === key ? before : {key, tabId: ''};
    const local = this.splits_.filter(split => !this.isStored_(split));
    this.splits_ = [
      ...local,
      ...stored.map(split => {
        const before = previous.get(split.id);
        return {
          id: split.id,
          left: half(split.left, before?.left),
          right: half(split.right, before?.right),
          ratio: clampRatio(split.ratio),
        };
      }),
    ];
  }

  private has_(split: Split, id: string): boolean {
    return holds(split.left, id) || holds(split.right, id);
  }

  private find_(id: string): Split|undefined {
    return this.splits_.find(split => this.has_(split, id));
  }

  private current_(half: SplitHalf): SplitRow|undefined {
    return this.resolve_(half.tabId) ?? this.resolve_(half.key);
  }

  private isStored_(split: Split): boolean {
    return [split.left, split.right].every(
        half => this.current_(half)?.stored !== false);
  }
}
