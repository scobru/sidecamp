import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import NodeID3 from 'node-id3';

export type RecorderFormat = 'mp3' | 'wav';
export type RecorderBitrate = 192 | 256 | 320;

export interface StartRecorderSessionOptions {
  outputDir?: string;
  format: RecorderFormat;
  bitrate?: RecorderBitrate;
  sampleRate: number;
  channels: number;
  artist?: string;
  album?: string;
}

export interface FinishTrackOptions {
  trackNumber: number;
  title?: string;
  trimTrailingBytes?: number;
}

export interface RecordedTrackInfo {
  id: string;
  trackNumber: number;
  title: string;
  artist: string;
  album: string;
  filePath: string;
  fileName: string;
  format: RecorderFormat;
  durationSec: number;
  sizeBytes: number;
}

interface SessionState {
  id: string;
  outputDir: string;
  format: RecorderFormat;
  bitrate: RecorderBitrate;
  sampleRate: number;
  channels: number;
  artist: string;
  album: string;
}

interface ActiveTrackState {
  sessionId: string;
  trackNumber: number;
  tmpPath: string;
  stream: fs.WriteStream;
  bytesWritten: number;
  closed: boolean;
}

export function sanitizeSegment(input: string, fallback: string): string {
  const cleaned = String(input || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return cleaned || fallback;
}

export function formatTrackFilename(
  trackNumber: number,
  title: string,
  format: RecorderFormat,
): string {
  const padded = String(Math.max(1, Math.floor(trackNumber))).padStart(2, '0');
  const safeTitle = sanitizeSegment(title, `Track ${padded}`);
  return `${padded} - ${safeTitle}.${format}`;
}

export function buildWavHeader(
  dataBytes: number,
  sampleRate: number,
  channels: number,
  bitDepth = 16,
): Buffer {
  const header = Buffer.alloc(44);
  const blockAlign = channels * (bitDepth / 8);
  const byteRate = sampleRate * blockAlign;
  const clampedData = Math.max(0, Math.min(dataBytes, 0xffffffff - 36));

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + clampedData, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format = 1
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(clampedData, 40);
  return header;
}

function defaultTimestampFolder(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Session ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
}

async function resolveUniqueDestPath(dir: string, filename: string): Promise<string> {
  const ext = path.extname(filename);
  const base = filename.slice(0, filename.length - ext.length);
  let candidate = path.join(dir, filename);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${counter})${ext}`);
    counter++;
  }
  return candidate;
}

function closeWriteStream(stream: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stream.writableFinished || stream.destroyed) {
      resolve();
      return;
    }
    const onFinish = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      stream.off('finish', onFinish);
      stream.off('close', onFinish);
      stream.off('error', onError);
    };
    stream.on('finish', onFinish);
    stream.on('close', onFinish);
    stream.on('error', onError);
    stream.end();
  });
}

export class RecorderService {
  private defaultBaseDir: string;
  private binDir: string;
  private sessions = new Map<string, SessionState>();
  private tracks = new Map<string, ActiveTrackState>();

  constructor(defaultBaseDir: string, binDir: string) {
    this.defaultBaseDir = defaultBaseDir;
    this.binDir = binDir;
  }

  public ensureFfmpegPath(): string {
    if (!fs.existsSync(this.binDir)) {
      fs.mkdirSync(this.binDir, { recursive: true });
    }
    const ffmpegDest = path.join(this.binDir, path.basename(ffmpegInstaller.path));
    if (!fs.existsSync(ffmpegDest)) {
      fs.copyFileSync(ffmpegInstaller.path, ffmpegDest);
      if (process.platform !== 'win32') {
        fs.chmodSync(ffmpegDest, 0o755);
      }
    }
    return ffmpegDest;
  }

  public async startSession(
    opts: StartRecorderSessionOptions,
  ): Promise<{ sessionId: string; outputDir: string }> {
    const customDir = typeof opts.outputDir === 'string' ? opts.outputDir.trim() : '';
    const outputDir = customDir
      ? path.resolve(customDir)
      : path.join(
          this.defaultBaseDir,
          sanitizeSegment(opts.album || '', defaultTimestampFolder()),
        );

    await fs.promises.mkdir(outputDir, { recursive: true });

    const sessionId = crypto.randomUUID();
    const bitrate: RecorderBitrate =
      opts.bitrate === 192 || opts.bitrate === 256 || opts.bitrate === 320
        ? opts.bitrate
        : 320;

    this.sessions.set(sessionId, {
      id: sessionId,
      outputDir,
      format: opts.format === 'wav' ? 'wav' : 'mp3',
      bitrate,
      sampleRate: Math.max(8000, Math.round(opts.sampleRate || 48000)),
      channels: opts.channels === 1 ? 1 : 2,
      artist: (opts.artist || '').trim(),
      album: (opts.album || '').trim(),
    });

    return { sessionId, outputDir };
  }

  public async beginTrack(sessionId: string, trackNumber: number): Promise<string> {
    if (!this.sessions.has(sessionId)) {
      throw new Error(`Unknown recorder session: ${sessionId}`);
    }
    const trackToken = crypto.randomUUID();
    const tmpPath = path.join(os.tmpdir(), `sidecamp-rec-${trackToken}.pcm`);
    const stream = fs.createWriteStream(tmpPath);
    stream.on('error', () => {
      // Errors surface when closing/finishing the track.
    });

    this.tracks.set(trackToken, {
      sessionId,
      trackNumber,
      tmpPath,
      stream,
      bytesWritten: 0,
      closed: false,
    });

    return trackToken;
  }

  public appendChunk(trackToken: string, chunk: Uint8Array): void {
    const track = this.tracks.get(trackToken);
    if (!track || track.closed || !chunk || chunk.byteLength === 0) return;
    const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    track.bytesWritten += buf.byteLength;
    track.stream.write(buf);
  }

  public async discardTrack(trackToken: string): Promise<void> {
    const track = this.tracks.get(trackToken);
    if (!track) return;
    this.tracks.delete(trackToken);
    track.closed = true;
    try {
      await closeWriteStream(track.stream);
    } catch {
      // Ignore stream close errors during discard.
    }
    await fs.promises.rm(track.tmpPath, { force: true }).catch(() => {});
  }

  public async finishTrack(
    sessionId: string,
    trackToken: string,
    opts: FinishTrackOptions,
  ): Promise<RecordedTrackInfo | null> {
    const session = this.sessions.get(sessionId);
    const track = this.tracks.get(trackToken);
    if (!session || !track || track.sessionId !== sessionId) {
      if (track) await this.discardTrack(trackToken);
      return null;
    }

    this.tracks.delete(trackToken);
    track.closed = true;

    try {
      await closeWriteStream(track.stream);

      const frameSize = session.channels * 2; // 16-bit s16le
      const rawTrim = Math.max(0, Math.floor(opts.trimTrailingBytes || 0));
      const alignedTrim = rawTrim - (rawTrim % frameSize);
      const rawEffective = Math.max(0, track.bytesWritten - alignedTrim);
      const effectiveBytes = rawEffective - (rawEffective % frameSize);

      if (effectiveBytes <= 0) {
        return null;
      }

      if (effectiveBytes < track.bytesWritten) {
        await fs.promises.truncate(track.tmpPath, effectiveBytes);
      }

      const padded = String(Math.max(1, Math.floor(opts.trackNumber))).padStart(2, '0');
      const title = sanitizeSegment(opts.title || '', `Track ${padded}`);
      const filename = formatTrackFilename(opts.trackNumber, title, session.format);
      await fs.promises.mkdir(session.outputDir, { recursive: true });
      const destPath = await resolveUniqueDestPath(session.outputDir, filename);

      if (session.format === 'wav') {
        await this.writeWavFile(
          track.tmpPath,
          destPath,
          effectiveBytes,
          session.sampleRate,
          session.channels,
        );
      } else {
        await this.encodeMp3File(track.tmpPath, destPath, session, {
          title,
          trackNumber: opts.trackNumber,
        });
      }

      const stat = await fs.promises.stat(destPath);
      const durationSec = effectiveBytes / (session.sampleRate * frameSize);

      return {
        id: trackToken,
        trackNumber: opts.trackNumber,
        title,
        artist: session.artist,
        album: session.album,
        filePath: destPath,
        fileName: path.basename(destPath),
        format: session.format,
        durationSec,
        sizeBytes: stat.size,
      };
    } finally {
      await fs.promises.rm(track.tmpPath, { force: true }).catch(() => {});
    }
  }

  private async writeWavFile(
    pcmPath: string,
    destPath: string,
    dataBytes: number,
    sampleRate: number,
    channels: number,
  ): Promise<void> {
    const header = buildWavHeader(dataBytes, sampleRate, channels, 16);
    const out = fs.createWriteStream(destPath);
    out.write(header);

    await new Promise<void>((resolve, reject) => {
      const inp = fs.createReadStream(pcmPath, { end: Math.max(0, dataBytes - 1) });
      inp.on('error', (err) => {
        out.destroy();
        reject(err);
      });
      out.on('error', reject);
      out.on('finish', resolve);
      inp.pipe(out);
    });
  }

  private async encodeMp3File(
    pcmPath: string,
    destPath: string,
    session: SessionState,
    meta: { title: string; trackNumber: number },
  ): Promise<void> {
    const ffmpegPath = this.ensureFfmpegPath();
    const args: string[] = [
      '-y',
      '-f',
      's16le',
      '-ar',
      String(session.sampleRate),
      '-ac',
      String(session.channels),
      '-i',
      pcmPath,
      '-codec:a',
      'libmp3lame',
      '-b:a',
      `${session.bitrate}k`,
      '-compression_level',
      '0', // LAME -q 0: best psychoacoustic quality (default is 3)
      '-id3v2_version',
      '3',
      '-metadata',
      `title=${meta.title}`,
      ...(session.artist ? ['-metadata', `artist=${session.artist}`] : []),
      ...(session.album ? ['-metadata', `album=${session.album}`] : []),
      '-metadata',
      `track=${meta.trackNumber}`,
      destPath,
    ];

    await new Promise<void>((resolve, reject) => {
      execFile(ffmpegPath, args, { maxBuffer: 4 * 1024 * 1024 }, (err, _stdout, stderr) => {
        if (err) {
          reject(new Error(`ffmpeg MP3 encode failed: ${stderr || err.message}`));
          return;
        }
        resolve();
      });
    });
  }

  public async stopSession(sessionId: string): Promise<void> {
    const tokensToDiscard: string[] = [];
    for (const [token, track] of this.tracks.entries()) {
      if (track.sessionId === sessionId) {
        tokensToDiscard.push(token);
      }
    }
    await Promise.all(tokensToDiscard.map((t) => this.discardTrack(t)));
    this.sessions.delete(sessionId);
  }

  public async renameTrack(
    filePath: string,
    newTitle: string,
    trackNumber: number,
    artist?: string,
    album?: string,
  ): Promise<{ filePath: string; fileName: string; title: string }> {
    const absOld = path.resolve(filePath);
    const extLower = path.extname(absOld).toLowerCase();
    const format: RecorderFormat = extLower === '.wav' ? 'wav' : 'mp3';
    const padded = String(Math.max(1, Math.floor(trackNumber))).padStart(2, '0');
    const cleanTitle = sanitizeSegment(newTitle, `Track ${padded}`);
    const dir = path.dirname(absOld);
    const desiredName = formatTrackFilename(trackNumber, cleanTitle, format);
    let targetPath = path.join(dir, desiredName);

    if (targetPath !== absOld) {
      if (fs.existsSync(targetPath)) {
        targetPath = await resolveUniqueDestPath(dir, desiredName);
      }
      await fs.promises.rename(absOld, targetPath);
    }

    if (format === 'mp3') {
      const tags: Record<string, string> = {
        title: cleanTitle,
        trackNumber: String(trackNumber),
      };
      if (artist && artist.trim()) tags.artist = artist.trim();
      if (album && album.trim()) tags.album = album.trim();
      const updated = NodeID3.update(tags, targetPath);
      if (updated instanceof Error) {
        throw updated;
      }
    }

    return {
      filePath: targetPath,
      fileName: path.basename(targetPath),
      title: cleanTitle,
    };
  }

  public async cleanupAll(): Promise<void> {
    const tokens = Array.from(this.tracks.keys());
    await Promise.all(tokens.map((t) => this.discardTrack(t)));
    this.sessions.clear();
  }
}
