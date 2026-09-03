/** Manages recent query history and circular navigation through draft and history entries. */
export class QueryHistoryManager {
  private historyIndex = -1;
  private tempQuery = "";

  reset(): void {
    this.historyIndex = -1;
    this.tempQuery = "";
  }

  get currentIndex(): number {
    return this.historyIndex;
  }

  set currentIndex(val: number) {
    this.historyIndex = val;
  }

  saveQuery(query: string, history: string[], maxHistory = 50): void {
    const trimmed = query.trim();
    if (trimmed.length === 0) return;

    const last = history[history.length - 1];
    if (last !== trimmed) {
      history.push(trimmed);
      if (history.length > maxHistory) {
        history.shift();
      }
    }
  }

  navigate(
    direction: number,
    currentValue: string,
    history: readonly string[]
  ): { query: string; index: number } | null {
    if (history.length === 0) return null;

    const ringSize = history.length + 1;
    let pos = this.historyIndex + 1;
    if (pos === 0) {
      this.tempQuery = currentValue;
    }

    for (let step = 0; step < ringSize; step++) {
      pos = (((pos - direction) % ringSize) + ringSize) % ringSize;
      const candidate =
        pos === 0 ? this.tempQuery : history[history.length - pos]!;
      if (candidate !== currentValue) {
        this.historyIndex = pos - 1;
        return { query: candidate, index: this.historyIndex };
      }
    }
    return null;
  }
}
