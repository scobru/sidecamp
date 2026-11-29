export type SplitterState = 'waiting' | 'recording';

export interface SilenceSplitterConfig {
  autoSplit: boolean;
  thresholdDb: number;
  silenceDurationMs: number;
  minTrackDurationMs: number;
  preRollMs?: number;
  attackHoldMs?: number;
  trailingSilenceKeepMs?: number;
}

export type SplitterAction =
  | { type: 'start-track'; preRollChunks: Uint8Array[] }
  | { type: 'append-chunk'; chunk: Uint8Array }
  | { type: 'finish-track'; trimTrailingBytes: number }
  | { type: 'discard-track' };

export interface SplitterStatus {
  state: SplitterState;
  trackDurationMs: number;
  silenceDurationMs: number;
  isSilent: boolean;
}

interface BufferedChunk {
  pcm: Uint8Array;
  durationMs: number;
}

export class SilenceSplitter {
  private config: Required<SilenceSplitterConfig>;
  private state: SplitterState = 'waiting';
  private preRollQueue: BufferedChunk[] = [];
  private preRollTotalMs = 0;
  private attackAccumMs = 0;
  private trackDurationMs = 0;
  private silenceDurationMs = 0;
  private trailingSilenceChunks: { bytes: number; durationMs: number }[] = [];
  private lastIsSilent = true;

  constructor(config: SilenceSplitterConfig) {
    this.config = {
      autoSplit: config.autoSplit,
      thresholdDb: config.thresholdDb,
      silenceDurationMs: config.silenceDurationMs,
      minTrackDurationMs: config.minTrackDurationMs,
      preRollMs: config.preRollMs ?? 400,
      attackHoldMs: config.attackHoldMs ?? 160,
      trailingSilenceKeepMs: config.trailingSilenceKeepMs ?? 250,
    };
  }

  public updateConfig(patch: Partial<SilenceSplitterConfig>): void {
    this.config = {
      ...this.config,
      ...patch,
      preRollMs: patch.preRollMs ?? this.config.preRollMs,
      attackHoldMs: patch.attackHoldMs ?? this.config.attackHoldMs,
      trailingSilenceKeepMs:
        patch.trailingSilenceKeepMs ?? this.config.trailingSilenceKeepMs,
    };
  }

  public getStatus(): SplitterStatus {
    return {
      state: this.state,
      trackDurationMs: this.trackDurationMs,
      silenceDurationMs: this.silenceDurationMs,
      isSilent: this.lastIsSilent,
    };
  }

  public processChunk(
    pcm: Uint8Array,
    rmsDb: number,
    durationMs: number,
  ): SplitterAction[] {
    const actions: SplitterAction[] = [];
    const isSilent = rmsDb < this.config.thresholdDb;
    this.lastIsSilent = isSilent;

    if (this.state === 'waiting') {
      if (!this.config.autoSplit) {
        this.state = 'recording';
        this.trackDurationMs = durationMs;
        this.silenceDurationMs = isSilent ? durationMs : 0;
        this.trailingSilenceChunks = isSilent
          ? [{ bytes: pcm.byteLength, durationMs }]
          : [];
        actions.push({ type: 'start-track', preRollChunks: [pcm] });
        return actions;
      }

      this.preRollQueue.push({ pcm, durationMs });
      this.preRollTotalMs += durationMs;

      if (!isSilent) {
        this.attackAccumMs += durationMs;
        if (this.attackAccumMs >= this.config.attackHoldMs) {
          this.state = 'recording';
          this.trackDurationMs = this.attackAccumMs;
          this.silenceDurationMs = 0;
          this.trailingSilenceChunks = [];
          const preRollChunks = this.preRollQueue.map((c) => c.pcm);
          this.preRollQueue = [];
          this.preRollTotalMs = 0;
          this.attackAccumMs = 0;
          actions.push({ type: 'start-track', preRollChunks });
        }
      } else {
        this.attackAccumMs = 0;
        while (
          this.preRollQueue.length > 0 &&
          this.preRollTotalMs - this.preRollQueue[0].durationMs >= this.config.preRollMs
        ) {
          const dropped = this.preRollQueue.shift()!;
          this.preRollTotalMs -= dropped.durationMs;
        }
      }

      return actions;
    }

    // state === 'recording'
    actions.push({ type: 'append-chunk', chunk: pcm });
    this.trackDurationMs += durationMs;

    if (isSilent) {
      this.silenceDurationMs += durationMs;
      this.trailingSilenceChunks.push({ bytes: pcm.byteLength, durationMs });

      if (
        this.config.autoSplit &&
        this.silenceDurationMs >= this.config.silenceDurationMs
      ) {
        const activeAudioMs = this.trackDurationMs - this.silenceDurationMs;
        if (activeAudioMs >= this.config.minTrackDurationMs) {
          actions.push({
            type: 'finish-track',
            trimTrailingBytes: this.computeTrimTrailingBytes(),
          });
        } else {
          actions.push({ type: 'discard-track' });
        }
        this.resetToWaiting();
      }
    } else {
      this.silenceDurationMs = 0;
      this.trailingSilenceChunks = [];
    }

    return actions;
  }

  public manualSplit(): SplitterAction[] {
    if (this.state !== 'recording') return [];
    const actions: SplitterAction[] = [];

    if (this.trackDurationMs >= 500) {
      actions.push({ type: 'finish-track', trimTrailingBytes: 0 });
    } else {
      actions.push({ type: 'discard-track' });
    }

    if (!this.lastIsSilent) {
      this.state = 'recording';
      this.trackDurationMs = 0;
      this.silenceDurationMs = 0;
      this.trailingSilenceChunks = [];
      this.preRollQueue = [];
      this.preRollTotalMs = 0;
      this.attackAccumMs = 0;
      actions.push({ type: 'start-track', preRollChunks: [] });
    } else {
      this.resetToWaiting();
    }

    return actions;
  }

  public stop(): SplitterAction[] {
    if (this.state !== 'recording') {
      this.resetToWaiting();
      return [];
    }

    const activeAudioMs = this.trackDurationMs - this.silenceDurationMs;
    const actions: SplitterAction[] = [];
    if (activeAudioMs >= 1000) {
      actions.push({
        type: 'finish-track',
        trimTrailingBytes: this.computeTrimTrailingBytes(),
      });
    } else {
      actions.push({ type: 'discard-track' });
    }
    this.resetToWaiting();
    return actions;
  }

  private computeTrimTrailingBytes(): number {
    let totalBytes = 0;
    let keptBytes = 0;
    let keptMs = 0;
    for (const seg of this.trailingSilenceChunks) {
      totalBytes += seg.bytes;
      if (keptMs < this.config.trailingSilenceKeepMs) {
        keptBytes += seg.bytes;
        keptMs += seg.durationMs;
      }
    }
    return Math.max(0, totalBytes - keptBytes);
  }

  private resetToWaiting(): void {
    this.state = 'waiting';
    this.preRollQueue = [];
    this.preRollTotalMs = 0;
    this.attackAccumMs = 0;
    this.trackDurationMs = 0;
    this.silenceDurationMs = 0;
    this.trailingSilenceChunks = [];
  }
}
