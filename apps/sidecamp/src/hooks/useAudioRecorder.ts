import { useState, useEffect, useRef, useCallback } from 'react';
import {
  SilenceSplitter,
  type SplitterAction,
  type SplitterState,
} from '../services/silenceSplitter';

export type RecorderSourceMode = 'system' | 'input';
export type RecorderFormat = 'mp3' | 'wav';
export type RecorderBitrate = 192 | 256 | 320;

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export interface RecordedTrack {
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

interface ActiveTrackBridge {
  trackNumber: number;
  token: string | null;
  buffered: Uint8Array[];
  closed: boolean;
  readyPromise: Promise<string>;
}

const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batchFrames = 4096;
    this.left = new Float32Array(this.batchFrames);
    this.right = new Float32Array(this.batchFrames);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) {
      return true;
    }
    const ch0 = input[0];
    const ch1 = input[1] || ch0;
    const len = ch0.length;

    let i = 0;
    while (i < len) {
      const space = this.batchFrames - this.offset;
      const copy = Math.min(space, len - i);
      this.left.set(ch0.subarray(i, i + copy), this.offset);
      this.right.set(ch1.subarray(i, i + copy), this.offset);
      this.offset += copy;
      i += copy;

      if (this.offset >= this.batchFrames) {
        this.flush();
      }
    }
    return true;
  }

  flush() {
    const frames = this.offset;
    if (frames === 0) return;

    const pcm = new Int16Array(frames * 2);
    let sumSq = 0;
    let peak = 0;

    for (let i = 0; i < frames; i++) {
      const l = Math.max(-1, Math.min(1, this.left[i]));
      const r = Math.max(-1, Math.min(1, this.right[i]));
      sumSq += l * l + r * r;
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peak) peak = al;
      if (ar > peak) peak = ar;

      // TPDF dither (±1 LSB) masks float->16-bit quantization distortion on quiet passages/fades.
      const dl = Math.round(l * 32767 + Math.random() - Math.random());
      const dr = Math.round(r * 32767 + Math.random() - Math.random());
      pcm[i * 2] = dl > 32767 ? 32767 : dl < -32768 ? -32768 : dl;
      pcm[i * 2 + 1] = dr > 32767 ? 32767 : dr < -32768 ? -32768 : dr;
    }

    const rms = Math.sqrt(sumSq / (frames * 2));
    const rmsDb = 20 * Math.log10(Math.max(rms, 1e-5));
    const peakDb = 20 * Math.log10(Math.max(peak, 1e-5));

    this.port.postMessage(
      {
        buffer: pcm.buffer,
        frames,
        rmsDb,
        peakDb,
      },
      [pcm.buffer],
    );
    this.offset = 0;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

function loadPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function savePref(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

export function useAudioRecorder() {
  const [platform, setPlatform] = useState<string>('win32');
  const [sourceMode, setSourceModeState] = useState<RecorderSourceMode>(() =>
    loadPref<RecorderSourceMode>('rec_source_mode', 'system'),
  );
  const [inputDevices, setInputDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceIdState] = useState<string>(() =>
    loadPref<string>('rec_device_id', 'default'),
  );

  const [format, setFormatState] = useState<RecorderFormat>(() =>
    loadPref<RecorderFormat>('rec_format', 'mp3'),
  );
  const [bitrate, setBitrateState] = useState<RecorderBitrate>(() =>
    loadPref<RecorderBitrate>('rec_bitrate', 320),
  );
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [sessionOutputDir, setSessionOutputDir] = useState('');

  const [autoSplit, setAutoSplitState] = useState<boolean>(() =>
    loadPref<boolean>('rec_auto_split', true),
  );
  const [thresholdDb, setThresholdDbState] = useState<number>(() =>
    loadPref<number>('rec_threshold_db', -42),
  );
  const [silenceDurationSec, setSilenceDurationSecState] = useState<number>(() =>
    loadPref<number>('rec_silence_sec', 2.0),
  );
  const [minTrackDurationSec, setMinTrackDurationSecState] = useState<number>(() =>
    loadPref<number>('rec_min_track_sec', 5),
  );

  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [splitterState, setSplitterState] = useState<SplitterState>('waiting');
  const [levelDb, setLevelDb] = useState(-60);
  const [peakDb, setPeakDb] = useState(-60);
  const [currentTrackNumber, setCurrentTrackNumber] = useState(0);
  const [currentTrackMs, setCurrentTrackMs] = useState(0);
  const [silenceMs, setSilenceMs] = useState(0);
  const [encodingCount, setEncodingCount] = useState(0);
  const [recordedTracks, setRecordedTracks] = useState<RecordedTrack[]>([]);
  const [error, setError] = useState('');

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const splitterRef = useRef<SilenceSplitter | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const isRecordingRef = useRef(false);
  const trackCounterRef = useRef(0);
  const currentBridgeRef = useRef<ActiveTrackBridge | null>(null);
  const pendingFinishesRef = useRef<Set<Promise<void>>>(new Set());

  const setSourceMode = useCallback((m: RecorderSourceMode) => {
    setSourceModeState(m);
    savePref('rec_source_mode', m);
  }, []);

  const setSelectedDeviceId = useCallback((id: string) => {
    setSelectedDeviceIdState(id);
    savePref('rec_device_id', id);
  }, []);

  const setFormat = useCallback((f: RecorderFormat) => {
    setFormatState(f);
    savePref('rec_format', f);
  }, []);

  const setBitrate = useCallback((b: RecorderBitrate) => {
    setBitrateState(b);
    savePref('rec_bitrate', b);
  }, []);

  const setAutoSplit = useCallback((v: boolean) => {
    setAutoSplitState(v);
    savePref('rec_auto_split', v);
    splitterRef.current?.updateConfig({ autoSplit: v });
  }, []);

  const setThresholdDb = useCallback((v: number) => {
    setThresholdDbState(v);
    savePref('rec_threshold_db', v);
    splitterRef.current?.updateConfig({ thresholdDb: v });
  }, []);

  const setSilenceDurationSec = useCallback((v: number) => {
    setSilenceDurationSecState(v);
    savePref('rec_silence_sec', v);
    splitterRef.current?.updateConfig({ silenceDurationMs: Math.round(v * 1000) });
  }, []);

  const setMinTrackDurationSec = useCallback((v: number) => {
    setMinTrackDurationSecState(v);
    savePref('rec_min_track_sec', v);
    splitterRef.current?.updateConfig({ minTrackDurationMs: Math.round(v * 1000) });
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
        }));
      setInputDevices(inputs);
    } catch {
      // Ignore enumerate failures when permissions aren't granted yet.
    }
  }, []);

  useEffect(() => {
    window.electronAPI?.recorderPlatform?.().then((p: string) => {
      if (p) setPlatform(p);
    });
    window.electronAPI?.recorderDefaultDir?.().then((dir: string) => {
      if (dir) setOutputDir((prev) => prev || dir);
    });
    void refreshDevices();

    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onDeviceChange = () => void refreshDevices();
    md.addEventListener('devicechange', onDeviceChange);
    return () => md.removeEventListener('devicechange', onDeviceChange);
  }, [refreshDevices]);

  const dispatchSplitterActions = useCallback((actions: SplitterAction[]) => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;

    for (const action of actions) {
      if (action.type === 'start-track') {
        trackCounterRef.current += 1;
        const trackNum = trackCounterRef.current;
        setCurrentTrackNumber(trackNum);

        const bridge: ActiveTrackBridge = {
          trackNumber: trackNum,
          token: null,
          buffered: [...action.preRollChunks],
          closed: false,
          readyPromise: window.electronAPI
            .recorderBeginTrack(sessionId, trackNum)
            .then((token: string) => {
              bridge.token = token;
              for (const chunk of bridge.buffered) {
                window.electronAPI.recorderSendChunk(token, chunk);
              }
              bridge.buffered = [];
              return token;
            }),
        };
        currentBridgeRef.current = bridge;
      } else if (action.type === 'append-chunk') {
        const bridge = currentBridgeRef.current;
        if (!bridge || bridge.closed) continue;
        if (bridge.token) {
          window.electronAPI.recorderSendChunk(bridge.token, action.chunk);
        } else {
          bridge.buffered.push(action.chunk);
        }
      } else if (action.type === 'finish-track') {
        const bridge = currentBridgeRef.current;
        currentBridgeRef.current = null;
        if (!bridge) continue;
        bridge.closed = true;

        setEncodingCount((c) => c + 1);
        const p = bridge.readyPromise
          .then((token) =>
            window.electronAPI.recorderFinishTrack(sessionId, token, {
              trackNumber: bridge.trackNumber,
              trimTrailingBytes: action.trimTrailingBytes,
            }),
          )
          .then((info: RecordedTrack | null) => {
            if (info) {
              setRecordedTracks((prev) => [...prev, info]);
            }
          })
          .catch((err: any) => {
            setError(err?.message || 'Failed to finalize recorded track.');
          })
          .finally(() => {
            setEncodingCount((c) => Math.max(0, c - 1));
          });

        pendingFinishesRef.current.add(p);
        void p.finally(() => pendingFinishesRef.current.delete(p));
      } else if (action.type === 'discard-track') {
        const bridge = currentBridgeRef.current;
        currentBridgeRef.current = null;
        if (!bridge) continue;
        bridge.closed = true;

        const p = bridge.readyPromise
          .then((token) => window.electronAPI.recorderDiscardTrack(token))
          .catch(() => {});

        pendingFinishesRef.current.add(p);
        void p.finally(() => pendingFinishesRef.current.delete(p));
      }
    }
  }, []);

  const teardownAudioGraph = useCallback(async () => {
    try {
      workletNodeRef.current?.port.close();
      workletNodeRef.current?.disconnect();
    } catch {
      // Ignore cleanup errors
    }
    workletNodeRef.current = null;

    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) {
        try {
          t.stop();
        } catch {
          // Ignore stop errors
        }
      }
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      audioCtxRef.current = null;
    }

    setLevelDb(-60);
    setPeakDb(-60);
  }, []);

  const stopRecording = useCallback(async () => {
    isRecordingRef.current = false;
    setIsRecording(false);
    setIsMonitoring(false);

    if (splitterRef.current) {
      const finalActions = splitterRef.current.stop();
      dispatchSplitterActions(finalActions);
      splitterRef.current = null;
    }

    await teardownAudioGraph();

    if (pendingFinishesRef.current.size > 0) {
      await Promise.allSettled(Array.from(pendingFinishesRef.current));
    }

    const sessionId = sessionIdRef.current;
    sessionIdRef.current = null;
    if (sessionId) {
      try {
        await window.electronAPI.recorderStopSession(sessionId);
      } catch {
        // Ignore stop session cleanup failure
      }
    }

    setSplitterState('waiting');
    setCurrentTrackMs(0);
    setSilenceMs(0);
  }, [dispatchSplitterActions, teardownAudioGraph]);

  const stopMonitoring = useCallback(async () => {
    if (isRecordingRef.current) {
      await stopRecording();
      return;
    }
    setIsMonitoring(false);
    await teardownAudioGraph();
  }, [stopRecording, teardownAudioGraph]);

  const acquireAudioStream = useCallback(async (): Promise<MediaStream> => {
    if (sourceMode === 'system') {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('System audio capture is not available in this environment.');
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        // Raw loopback: no voice-call DSP (it pumps/gates music).
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
        },
        video: true,
      });
      // Immediately release dummy screen video track so capture uses zero GPU/video CPU.
      for (const vt of stream.getVideoTracks()) {
        vt.stop();
        stream.removeTrack(vt);
      }
      if (stream.getAudioTracks().length === 0) {
        for (const t of stream.getTracks()) t.stop();
        throw new Error(
          platform === 'win32'
            ? 'No system loopback audio track returned by Windows.'
            : 'System audio loopback is only automatic on Windows. On macOS/Linux, switch to Audio Input and choose your Monitor or virtual loopback device.',
        );
      }
      return stream;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Audio input capture is not available in this environment.');
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 2,
      ...(selectedDeviceId && selectedDeviceId !== 'default'
        ? { deviceId: { exact: selectedDeviceId } }
        : {}),
    };

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });
    // Refresh device labels once permission is granted
    void refreshDevices();
    return stream;
  }, [platform, refreshDevices, selectedDeviceId, sourceMode]);

  const setupAudioGraph = useCallback(
    async (stream: MediaStream): Promise<number> => {
      // Run the graph at the source's native rate (no browser resampling) and with
      // large buffers ('playback') so UI load can't cause dropouts/clicks.
      const nativeRate = stream.getAudioTracks()[0]?.getSettings().sampleRate;
      const ctx = new AudioContext({
        latencyHint: 'playback',
        ...(nativeRate ? { sampleRate: nativeRate } : {}),
      });
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }

      const srcNode = ctx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(ctx, 'pcm-capture-processor');
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent) => {
        const { buffer, frames, rmsDb, peakDb: pDb } = event.data as {
          buffer: ArrayBuffer;
          frames: number;
          rmsDb: number;
          peakDb: number;
        };
        setLevelDb(Math.max(-60, Math.min(0, rmsDb)));
        setPeakDb(Math.max(-60, Math.min(0, pDb)));

        if (isRecordingRef.current && splitterRef.current) {
          const pcm = new Uint8Array(buffer);
          const durationMs = (frames / ctx.sampleRate) * 1000;
          const actions = splitterRef.current.processChunk(pcm, rmsDb, durationMs);
          if (actions.length > 0) {
            dispatchSplitterActions(actions);
          }
          const status = splitterRef.current.getStatus();
          setSplitterState(status.state);
          setCurrentTrackMs(status.trackDurationMs);
          setSilenceMs(status.silenceDurationMs);
        }
      };

      srcNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(ctx.destination);
      workletNodeRef.current = workletNode;
      streamRef.current = stream;

      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          if (isRecordingRef.current) {
            setError('Audio source stopped unexpectedly; finalizing current track.');
            void stopRecording();
          } else {
            void stopMonitoring();
          }
        };
      }

      return ctx.sampleRate;
    },
    [dispatchSplitterActions, stopMonitoring, stopRecording],
  );

  const startMonitoring = useCallback(async () => {
    setError('');
    if (isRecordingRef.current) return;
    await teardownAudioGraph();
    try {
      const stream = await acquireAudioStream();
      await setupAudioGraph(stream);
      setIsMonitoring(true);
    } catch (err: any) {
      await teardownAudioGraph();
      setIsMonitoring(false);
      setError(err?.message || 'Could not open audio device.');
    }
  }, [acquireAudioStream, setupAudioGraph, teardownAudioGraph]);

  const startRecording = useCallback(async () => {
    setError('');
    if (isRecordingRef.current) return;
    await teardownAudioGraph();

    let stream: MediaStream | null = null;
    try {
      stream = await acquireAudioStream();
      const sampleRate = await setupAudioGraph(stream);

      const session = await window.electronAPI.recorderStartSession({
        outputDir: outputDir.trim() || undefined,
        format,
        bitrate,
        sampleRate,
        channels: 2,
        artist: artist.trim() || undefined,
        album: album.trim() || undefined,
      });

      sessionIdRef.current = session.sessionId;
      setSessionOutputDir(session.outputDir);
      trackCounterRef.current = 0;
      setCurrentTrackNumber(0);

      splitterRef.current = new SilenceSplitter({
        autoSplit,
        thresholdDb,
        silenceDurationMs: Math.round(silenceDurationSec * 1000),
        minTrackDurationMs: Math.round(minTrackDurationSec * 1000),
      });

      isRecordingRef.current = true;
      setIsMonitoring(false);
      setIsRecording(true);
      setSplitterState(autoSplit ? 'waiting' : 'recording');
      setCurrentTrackMs(0);
      setSilenceMs(0);
    } catch (err: any) {
      isRecordingRef.current = false;
      setIsRecording(false);
      splitterRef.current = null;
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      await teardownAudioGraph();
      setError(err?.message || 'Failed to start recording.');
    }
  }, [
    acquireAudioStream,
    album,
    artist,
    autoSplit,
    bitrate,
    format,
    minTrackDurationSec,
    outputDir,
    setupAudioGraph,
    silenceDurationSec,
    teardownAudioGraph,
    thresholdDb,
  ]);

  const splitNow = useCallback(() => {
    if (!isRecordingRef.current || !splitterRef.current) return;
    const actions = splitterRef.current.manualSplit();
    if (actions.length > 0) {
      dispatchSplitterActions(actions);
    }
    const status = splitterRef.current.getStatus();
    setSplitterState(status.state);
    setCurrentTrackMs(status.trackDurationMs);
    setSilenceMs(status.silenceDurationMs);
  }, [dispatchSplitterActions]);

  const renameTrack = useCallback(
    async (trackId: string, newTitle: string) => {
      const target = recordedTracks.find((t) => t.id === trackId);
      if (!target) return;
      try {
        const res = await window.electronAPI.recorderRenameTrack(
          target.filePath,
          newTitle,
          target.trackNumber,
          target.artist,
          target.album,
        );
        setRecordedTracks((prev) =>
          prev.map((t) =>
            t.id === trackId
              ? {
                  ...t,
                  title: res.title,
                  filePath: res.filePath,
                  fileName: res.fileName,
                }
              : t,
          ),
        );
      } catch (err: any) {
        setError(err?.message || 'Could not rename track.');
      }
    },
    [recordedTracks],
  );

  const deleteTrack = useCallback(
    async (trackId: string) => {
      const target = recordedTracks.find((t) => t.id === trackId);
      if (!target) return;
      try {
        await window.electronAPI.recorderDeleteTrack(target.filePath);
        setRecordedTracks((prev) => prev.filter((t) => t.id !== trackId));
      } catch (err: any) {
        setError(err?.message || 'Could not delete track.');
      }
    },
    [recordedTracks],
  );

  const pickOutputDir = useCallback(async () => {
    const picked = await window.electronAPI.pickFolder();
    if (picked) {
      setOutputDir(picked);
      setSessionOutputDir(picked);
    }
  }, []);

  const openOutputFolder = useCallback(async () => {
    const dir = sessionOutputDir || outputDir;
    await window.electronAPI.recorderOpenFolder(dir);
  }, [outputDir, sessionOutputDir]);

  const clearSessionTracks = useCallback(() => {
    setRecordedTracks([]);
  }, []);

  useEffect(() => {
    return () => {
      if (isRecordingRef.current) {
        void stopRecording();
      } else {
        void teardownAudioGraph();
      }
    };
  }, [stopRecording, teardownAudioGraph]);

  return {
    platform,
    sourceMode,
    setSourceMode,
    inputDevices,
    selectedDeviceId,
    setSelectedDeviceId,
    refreshDevices,
    format,
    setFormat,
    bitrate,
    setBitrate,
    artist,
    setArtist,
    album,
    setAlbum,
    outputDir,
    sessionOutputDir,
    pickOutputDir,
    openOutputFolder,
    autoSplit,
    setAutoSplit,
    thresholdDb,
    setThresholdDb,
    silenceDurationSec,
    setSilenceDurationSec,
    minTrackDurationSec,
    setMinTrackDurationSec,
    isMonitoring,
    isRecording,
    splitterState,
    levelDb,
    peakDb,
    currentTrackNumber,
    currentTrackMs,
    silenceMs,
    encodingCount,
    recordedTracks,
    error,
    setError,
    startMonitoring,
    stopMonitoring,
    startRecording,
    stopRecording,
    splitNow,
    renameTrack,
    deleteTrack,
    clearSessionTracks,
  };
}

export type UseAudioRecorderReturn = ReturnType<typeof useAudioRecorder>;
