import { describe, it, expect } from 'vitest';
import { SilenceSplitter, type SplitterAction } from './silenceSplitter';

const CHUNK_MS = 100;
const CHUNK_BYTES = 19200; // ~100ms stereo 48kHz s16le

function chunk(fillByte = 1): Uint8Array {
  return new Uint8Array(CHUNK_BYTES).fill(fillByte);
}

function feed(
  splitter: SilenceSplitter,
  count: number,
  rmsDb: number,
  fillByte = 1,
): SplitterAction[] {
  const all: SplitterAction[] = [];
  for (let i = 0; i < count; i++) {
    all.push(...splitter.processChunk(chunk(fillByte), rmsDb, CHUNK_MS));
  }
  return all;
}

describe('SilenceSplitter', () => {
  it('1. ignores initial silence while waiting', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 5000,
    });

    const actions = feed(splitter, 30, -60);
    expect(actions).toEqual([]);
    expect(splitter.getStatus().state).toBe('waiting');
  });

  it('2. ignores brief vinyl clicks/pops shorter than attackHoldMs', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 5000,
      attackHoldMs: 160,
    });

    feed(splitter, 5, -60);
    const popActions = feed(splitter, 1, -15); // 100ms < 160ms
    const afterSilence = feed(splitter, 5, -60);
    expect(popActions).toEqual([]);
    expect(afterSilence).toEqual([]);
    expect(splitter.getStatus().state).toBe('waiting');
  });

  it('3. preserves pre-roll chunks when audio starts', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 5000,
      preRollMs: 300,
      attackHoldMs: 160,
    });

    feed(splitter, 5, -60, 0);
    const actions = feed(splitter, 2, -20, 9); // 200ms >= 160ms
    expect(actions.length).toBe(1);
    expect(actions[0].type).toBe('start-track');
    if (actions[0].type === 'start-track') {
      // 300ms pre-roll (3 silent chunks) + 2 attack chunks = 5 chunks
      expect(actions[0].preRollChunks.length).toBeGreaterThanOrEqual(4);
      expect(actions[0].preRollChunks[actions[0].preRollChunks.length - 1][0]).toBe(9);
    }
    expect(splitter.getStatus().state).toBe('recording');
  });

  it('4. does not split on a short pause inside a song', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 3000,
    });

    feed(splitter, 40, -18); // 4s music
    const pauseActions = feed(splitter, 10, -55); // 1s pause (< 2s)
    expect(pauseActions.some((a) => a.type === 'finish-track')).toBe(false);
    expect(splitter.getStatus().state).toBe('recording');

    const resumeActions = feed(splitter, 10, -18);
    expect(resumeActions.every((a) => a.type === 'append-chunk')).toBe(true);
    expect(splitter.getStatus().silenceDurationMs).toBe(0);
  });

  it('5. splits on silence gap and trims excess trailing silence', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 1000,
      minTrackDurationMs: 2000,
      trailingSilenceKeepMs: 250,
    });

    feed(splitter, 30, -15); // 3s music
    const gapActions = feed(splitter, 10, -60); // 1s silence -> triggers split

    const finish = gapActions.find((a) => a.type === 'finish-track');
    expect(finish).toBeDefined();
    if (finish && finish.type === 'finish-track') {
      // Keeps 3 chunks (300ms >= 250ms), trims remaining 7 chunks
      expect(finish.trimTrailingBytes).toBe(7 * CHUNK_BYTES);
    }
    expect(splitter.getStatus().state).toBe('waiting');
  });

  it('6. splits two consecutive tracks cleanly', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 1000,
      minTrackDurationMs: 2000,
    });

    const a1 = feed(splitter, 30, -15);
    const g1 = feed(splitter, 10, -60);
    const a2 = feed(splitter, 30, -15);
    const g2 = feed(splitter, 10, -60);

    const all = [...a1, ...g1, ...a2, ...g2];
    expect(all.filter((a) => a.type === 'start-track')).toHaveLength(2);
    expect(all.filter((a) => a.type === 'finish-track')).toHaveLength(2);
  });

  it('7. discards short burst shorter than minTrackDurationMs', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 1000,
      minTrackDurationMs: 5000,
      attackHoldMs: 160,
    });

    feed(splitter, 10, -20); // 1s < 5s min
    const gap = feed(splitter, 10, -60);
    expect(gap.some((a) => a.type === 'discard-track')).toBe(true);
    expect(gap.some((a) => a.type === 'finish-track')).toBe(false);
    expect(splitter.getStatus().state).toBe('waiting');
  });

  it('8. continuous mode (autoSplit: false) ignores silence gaps', () => {
    const splitter = new SilenceSplitter({
      autoSplit: false,
      thresholdDb: -40,
      silenceDurationMs: 500,
      minTrackDurationMs: 1000,
    });

    const start = feed(splitter, 5, -60);
    expect(start[0].type).toBe('start-track');
    const middle = feed(splitter, 30, -60);
    expect(middle.every((a) => a.type === 'append-chunk')).toBe(true);
    expect(splitter.getStatus().state).toBe('recording');
  });

  it('9. manualSplit cuts mid-song and starts a new track when audio is active', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 5000,
    });

    feed(splitter, 15, -18);
    const splitActions = splitter.manualSplit();
    expect(splitActions.map((a) => a.type)).toEqual(['finish-track', 'start-track']);
    expect(splitter.getStatus().state).toBe('recording');
  });

  it('10. stop finalizes active tracks >= 1s and discards sub-1s fragments', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -40,
      silenceDurationMs: 2000,
      minTrackDurationMs: 5000,
    });

    feed(splitter, 20, -20); // 2s
    const stopOk = splitter.stop();
    expect(stopOk[0].type).toBe('finish-track');

    feed(splitter, 4, -20); // 400ms active < 1s
    const stopShort = splitter.stop();
    expect(stopShort).toEqual([{ type: 'discard-track' }]);
  });

  it('11. updateConfig changes threshold and silence gap live mid-track', () => {
    const splitter = new SilenceSplitter({
      autoSplit: true,
      thresholdDb: -50,
      silenceDurationMs: 5000,
      minTrackDurationMs: 1000,
    });

    feed(splitter, 20, -20); // 2s music
    feed(splitter, 6, -42); // above -50dB so still active
    expect(splitter.getStatus().state).toBe('recording');

    splitter.updateConfig({ thresholdDb: -35, silenceDurationMs: 500 });
    const actions = feed(splitter, 5, -42); // now below -35dB for 500ms
    expect(actions.some((a) => a.type === 'finish-track')).toBe(true);
  });
});
