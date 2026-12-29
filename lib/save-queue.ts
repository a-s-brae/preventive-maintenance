// Saves checklist answers as they're entered, one at a time, and never loses
// track of one: an answer stays in the queue until the server has it. Pure (the
// sending and the display are passed in), so the rules are tested.

export type SaveState =
  | { kind: "idle" | "saving" | "saved" }
  /** `lost`: not saved, still trying. `refused`: the server said no, and why. */
  | { kind: "error"; lost: number[]; refused: [index: number, message: string][] };

/** How long to wait before trying again by itself. */
export const RETRY_MS = 10_000;

export class SaveQueue<T extends object> {
  private waiting = new Map<number, T>();
  private lost = new Set<number>();
  private refused = new Map<number, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private stopped = false;

  constructor(
    private send: (index: number, value: T) => Promise<{ error?: string }>,
    private onState: (state: SaveState) => void,
  ) {}

  /** A new answer for an item, sent after `delay` ms (while someone's typing) or now. */
  change(index: number, value: T, delay = 0) {
    this.waiting.set(index, value);
    this.refused.delete(index);
    this.report();
    if (delay) this.schedule(delay);
    else void this.flush();
  }

  /** Send everything that's waiting, now. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.sending || !this.waiting.size) return;
    this.sending = true;
    // Each value is tried once per round; one that fails doesn't hold up the rest.
    const failed = new Set<T>();
    for (;;) {
      const next = [...this.waiting].find(([, v]) => !failed.has(v));
      if (!next) break;
      const [index, value] = next;
      try {
        const { error } = await this.send(index, value);
        this.lost.delete(index);
        // Changed again while this was being sent: the newer answer is still waiting.
        if (this.waiting.get(index) === value) {
          this.waiting.delete(index);
          if (error) this.refused.set(index, error);
        }
      } catch {
        failed.add(value);
        this.lost.add(index);
      }
      this.report();
    }
    this.sending = false;
    this.report();
    if (this.waiting.size && !this.stopped) this.schedule(RETRY_MS);
  }

  /** Some answers aren't on the server. */
  get unsaved(): boolean {
    return this.waiting.size > 0 || this.refused.size > 0;
  }

  start() {
    this.stopped = false;
  }

  /** The page is closing: try what's waiting once more, then stop. */
  stop() {
    this.stopped = true;
    void this.flush();
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  private report() {
    if (this.stopped) return;
    if (this.lost.size || this.refused.size) this.onState({ kind: "error", lost: [...this.lost], refused: [...this.refused] });
    else this.onState({ kind: this.sending || this.waiting.size ? "saving" : "saved" });
  }
}
