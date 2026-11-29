import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import NodeID3 from 'node-id3';
import {
  RecorderService,
  buildWavHeader,
  formatTrackFilename,
  sanitizeSegment,
} from './recorder';

function makeTonePcm(
  durationSec: number,
  sampleRate = 48000,
  channels = 2,
  freqHz = 440,
): Buffer {
  const totalFrames = Math.floor(durationSec * sampleRate);
  const buf = Buffer.alloc(totalFrames * channels * 2);
  for (let i = 0; i < totalFrames; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 16000);
    for (let ch = 0; ch < channels; ch++) {
      buf.writeInt16LE(sample, (i * channels + ch) * 2);
    }
  }
  return buf;
}

describe('Recorder helpers', () => {
  it('builds a valid 44-byte RIFF/WAVE PCM header', () => {
    const dataBytes = 192000;
    const hdr = buildWavHeader(dataBytes, 48000, 2, 16);
    expect(hdr.length).toBe(44);
    expect(hdr.toString('ascii', 0, 4)).toBe('RIFF');
    expect(hdr.readUInt32LE(4)).toBe(36 + dataBytes);
    expect(hdr.toString('ascii', 8, 12)).toBe('WAVE');
    expect(hdr.toString('ascii', 12, 16)).toBe('fmt ');
    expect(hdr.readUInt32LE(16)).toBe(16);
    expect(hdr.readUInt16LE(20)).toBe(1);
    expect(hdr.readUInt16LE(22)).toBe(2);
    expect(hdr.readUInt32LE(24)).toBe(48000);
    expect(hdr.readUInt32LE(28)).toBe(48000 * 4);
    expect(hdr.readUInt16LE(32)).toBe(4);
    expect(hdr.readUInt16LE(34)).toBe(16);
    expect(hdr.toString('ascii', 36, 40)).toBe('data');
    expect(hdr.readUInt32LE(40)).toBe(dataBytes);
  });

  it('sanitizes filenames and pads track numbers', () => {
    expect(sanitizeSegment('  A/B:C*D?  ', 'Fallback')).toBe('A B C D');
    expect(sanitizeSegment('...', 'Fallback')).toBe('Fallback');
    expect(formatTrackFilename(1, 'Vinyl Side A', 'mp3')).toBe('01 - Vinyl Side A.mp3');
    expect(formatTrackFilename(12, 'Track:12', 'wav')).toBe('12 - Track 12.wav');
  });
});

describe('RecorderService', () => {
  let tmpRoot: string;
  let baseDir: string;
  let binDir: string;
  let service: RecorderService;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecamp-rec-test-'));
    baseDir = path.join(tmpRoot, 'Recordings');
    binDir = path.join(tmpRoot, 'bin');
    service = new RecorderService(baseDir, binDir);
  });

  afterEach(async () => {
    await service.cleanupAll();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('writes a WAV file, trims trailing silence bytes, renames it, and cleans temp PCM', async () => {
    const { sessionId, outputDir } = await service.startSession({
      format: 'wav',
      sampleRate: 48000,
      channels: 2,
      artist: 'Miles Davis',
      album: 'Kind of Blue',
    });

    expect(outputDir).toBe(path.join(baseDir, 'Kind of Blue'));
    expect(fs.existsSync(outputDir)).toBe(true);

    const token = await service.beginTrack(sessionId, 1);
    const pcm = makeTonePcm(0.25, 48000, 2); // 48000 bytes
    service.appendChunk(token, pcm);

    const trimBytes = 4800; // 0.025s trimmed
    const info = await service.finishTrack(sessionId, token, {
      trackNumber: 1,
      title: 'So What',
      trimTrailingBytes: trimBytes,
    });

    expect(info).not.toBeNull();
    expect(info!.format).toBe('wav');
    expect(info!.fileName).toBe('01 - So What.wav');
    expect(fs.existsSync(info!.filePath)).toBe(true);

    const written = fs.readFileSync(info!.filePath);
    const expectedPcmBytes = pcm.length - trimBytes;
    expect(written.length).toBe(44 + expectedPcmBytes);
    expect(written.readUInt32LE(40)).toBe(expectedPcmBytes);

    // Temp file should be cleaned up
    const pcmTemp = path.join(os.tmpdir(), `sidecamp-rec-${token}.pcm`);
    expect(fs.existsSync(pcmTemp)).toBe(false);

    // Rename WAV
    const renamed = await service.renameTrack(info!.filePath, 'Blue in Green', 2);
    expect(renamed.fileName).toBe('02 - Blue in Green.wav');
    expect(fs.existsSync(renamed.filePath)).toBe(true);
    expect(fs.existsSync(info!.filePath)).toBe(false);

    await service.stopSession(sessionId);
  });

  it('encodes an MP3 file with bundled ffmpeg and updates ID3 tags on rename', async () => {
    const customDir = path.join(tmpRoot, 'CustomOut');
    const { sessionId, outputDir } = await service.startSession({
      outputDir: customDir,
      format: 'mp3',
      bitrate: 192,
      sampleRate: 48000,
      channels: 2,
      artist: 'Aphex Twin',
      album: 'SAW',
    });

    expect(outputDir).toBe(path.resolve(customDir));

    const token = await service.beginTrack(sessionId, 1);
    const pcm = makeTonePcm(0.3, 48000, 2);
    service.appendChunk(token, pcm);

    const info = await service.finishTrack(sessionId, token, {
      trackNumber: 1,
      title: 'Xtal',
    });

    expect(info).not.toBeNull();
    expect(info!.format).toBe('mp3');
    expect(info!.fileName).toBe('01 - Xtal.mp3');
    expect(info!.sizeBytes).toBeGreaterThan(500);
    expect(fs.existsSync(info!.filePath)).toBe(true);

    const tagsBefore = NodeID3.read(info!.filePath);
    expect(tagsBefore.title).toBe('Xtal');
    expect(tagsBefore.artist).toBe('Aphex Twin');

    const renamed = await service.renameTrack(
      info!.filePath,
      'Tha',
      2,
      'Aphex Twin',
      'SAW',
    );
    expect(renamed.fileName).toBe('02 - Tha.mp3');
    const tagsAfter = NodeID3.read(renamed.filePath);
    expect(tagsAfter.title).toBe('Tha');

    const pcmTemp = path.join(os.tmpdir(), `sidecamp-rec-${token}.pcm`);
    expect(fs.existsSync(pcmTemp)).toBe(false);

    await service.stopSession(sessionId);
  }, 15000);

  it('discards temp PCM file without producing output when discardTrack is called', async () => {
    const { sessionId, outputDir } = await service.startSession({
      format: 'wav',
      sampleRate: 48000,
      channels: 2,
      album: 'DiscardTest',
    });

    const token = await service.beginTrack(sessionId, 1);
    service.appendChunk(token, makeTonePcm(0.1, 48000, 2));
    await service.discardTrack(token);

    const pcmTemp = path.join(os.tmpdir(), `sidecamp-rec-${token}.pcm`);
    expect(fs.existsSync(pcmTemp)).toBe(false);
    expect(fs.readdirSync(outputDir)).toEqual([]);

    await service.stopSession(sessionId);
  });
});
