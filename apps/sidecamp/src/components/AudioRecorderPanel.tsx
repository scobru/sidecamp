import { useState } from 'react';
import {
  Activity,
  Check,
  FolderOpen,
  Mic,
  MonitorSpeaker,
  Pencil,
  Play,
  RefreshCw,
  Scissors,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from './Button';
import type {
  RecordedTrack,
  RecorderBitrate,
  UseAudioRecorderReturn,
} from '../hooks/useAudioRecorder';

interface AudioRecorderPanelProps {
  recorder: UseAudioRecorderReturn;
  onPlayTrack: (track: RecordedTrack) => void;
  onQueueForUpload: (tracks: RecordedTrack[]) => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDurationSec(secs: number): string {
  const totalSec = Math.max(0, Math.round(secs));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function dbToPercent(db: number): number {
  const clamped = Math.max(-60, Math.min(0, db));
  return ((clamped + 60) / 60) * 100;
}

export function AudioRecorderPanel({
  recorder,
  onPlayTrack,
  onQueueForUpload,
}: AudioRecorderPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const levelPct = dbToPercent(recorder.levelDb);
  const peakPct = dbToPercent(recorder.peakDb);
  const thresholdPct = dbToPercent(recorder.thresholdDb);
  const isActive = recorder.isMonitoring || recorder.isRecording;

  const commitRename = async (trackId: string) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (!trimmed) return;
    await recorder.renameTrack(trackId, trimmed);
  };

  const renderStatusBadge = () => {
    if (recorder.isRecording) {
      if (recorder.splitterState === 'waiting') {
        return (
          <span className="rec-status-pill waiting">
            <span className="rec-dot-pulse" />
            Waiting for audio...
          </span>
        );
      }
      if (recorder.autoSplit && recorder.silenceMs >= 250) {
        return (
          <span className="rec-status-pill silence">
            <span className="rec-dot-pulse" />
            Track #{recorder.currentTrackNumber} ({formatMs(recorder.currentTrackMs)}) · Silence{' '}
            {(recorder.silenceMs / 1000).toFixed(1)}s / {recorder.silenceDurationSec.toFixed(1)}s
          </span>
        );
      }
      return (
        <span className="rec-status-pill recording">
          <span className="rec-dot-pulse" />
          Recording Track #{recorder.currentTrackNumber} ({formatMs(recorder.currentTrackMs)})
        </span>
      );
    }

    if (recorder.isMonitoring) {
      return (
        <span className="rec-status-pill monitoring">
          <Activity size={12} />
          Monitoring Level
        </span>
      );
    }

    return <span className="rec-status-pill idle">Idle</span>;
  };

  return (
    <div className="recorder-workspace">
      {/* Source, VU Meter & Transport */}
      <div className="glass-card recorder-card">
        <div className="recorder-header-row">
          <div className="downloader-subtabs">
            <button
              type="button"
              className={`subtab-btn ${recorder.sourceMode === 'system' ? 'active' : ''}`}
              disabled={isActive}
              onClick={() => recorder.setSourceMode('system')}
            >
              <MonitorSpeaker size={12} style={{ marginRight: 5, verticalAlign: -1 }} />
              System Audio (PC)
            </button>
            <button
              type="button"
              className={`subtab-btn ${recorder.sourceMode === 'input' ? 'active' : ''}`}
              disabled={isActive}
              onClick={() => recorder.setSourceMode('input')}
            >
              <Mic size={12} style={{ marginRight: 5, verticalAlign: -1 }} />
              Audio Input (Line-In / USB)
            </button>
          </div>

          <div className="btn-group">
            {renderStatusBadge()}
            {recorder.encodingCount > 0 && (
              <span className="rec-status-pill encoding">
                Encoding {recorder.encodingCount}...
              </span>
            )}
          </div>
        </div>

        {recorder.sourceMode === 'input' && (
          <div className="recorder-device-row">
            <select
              className="glass-input"
              value={recorder.selectedDeviceId}
              disabled={isActive}
              onChange={(e) => recorder.setSelectedDeviceId(e.target.value)}
            >
              <option value="default">Default System Input</option>
              {recorder.inputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              disabled={isActive}
              onClick={() => void recorder.refreshDevices()}
              title="Refresh audio input devices"
            >
              <RefreshCw size={13} />
            </Button>
          </div>
        )}

        {recorder.sourceMode === 'system' && recorder.platform !== 'win32' && (
          <p className="recorder-hint">
            Native system loopback works automatically on Windows. On macOS/Linux, if no system
            audio is captured, switch to <strong>Audio Input</strong> and select your Monitor or
            virtual loopback device (e.g. PipeWire/PulseAudio Monitor or BlackHole).
          </p>
        )}

        {/* Live VU Meter with Silence Threshold Marker */}
        <div className="vu-meter-box">
          <div className="vu-meter-labels">
            <span>Input Level</span>
            <span className="vu-db-readout">
              {recorder.levelDb <= -59.5 ? '-∞' : `${recorder.levelDb.toFixed(1)} dB`}
              {recorder.autoSplit ? ` · Split threshold ${recorder.thresholdDb} dB` : ''}
            </span>
          </div>
          <div className="vu-meter-track">
            <div
              className={`vu-meter-fill ${
                recorder.levelDb >= -3 ? 'hot' : recorder.levelDb >= recorder.thresholdDb ? 'active' : 'quiet'
              }`}
              style={{ width: `${levelPct}%` }}
            />
            {peakPct > 1 && (
              <div className="vu-peak-marker" style={{ left: `${peakPct}%` }} />
            )}
            {recorder.autoSplit && (
              <div
                className="vu-threshold-line"
                style={{ left: `${thresholdPct}%` }}
                title={`Silence threshold: ${recorder.thresholdDb} dB`}
              />
            )}
          </div>
        </div>

        {/* Transport Controls */}
        <div className="btn-group" style={{ justifyContent: 'space-between' }}>
          <div className="btn-group">
            {!recorder.isRecording ? (
              <>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => void recorder.startRecording()}
                >
                  <span className="rec-btn-dot" />
                  Start Recording
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() =>
                    void (recorder.isMonitoring
                      ? recorder.stopMonitoring()
                      : recorder.startMonitoring())
                  }
                >
                  <Activity size={14} />
                  {recorder.isMonitoring ? 'Stop Monitor' : 'Monitor Level'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="danger"
                  size="md"
                  onClick={() => void recorder.stopRecording()}
                >
                  <Square size={13} />
                  Stop Recording
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  disabled={recorder.splitterState !== 'recording'}
                  onClick={recorder.splitNow}
                  title="Finalize current track and start a new file right away"
                >
                  <Scissors size={14} />
                  Split Track Now
                </Button>
              </>
            )}
          </div>
        </div>

        {recorder.error && (
          <div className="recorder-error-banner">
            <span>{recorder.error}</span>
            <button
              type="button"
              className="recorder-error-close"
              onClick={() => recorder.setError('')}
            >
              ×
            </button>
          </div>
        )}
      </div>

      {/* Output & Auto-Split Settings */}
      <div className="recorder-grid">
        <div className="glass-card recorder-card">
          <div className="recorder-section-title">Output & Metadata</div>

          <div className="recorder-row-inline">
            <div className="downloader-subtabs">
              <button
                type="button"
                className={`subtab-btn ${recorder.format === 'mp3' ? 'active' : ''}`}
                disabled={recorder.isRecording}
                onClick={() => recorder.setFormat('mp3')}
              >
                MP3
              </button>
              <button
                type="button"
                className={`subtab-btn ${recorder.format === 'wav' ? 'active' : ''}`}
                disabled={recorder.isRecording}
                onClick={() => recorder.setFormat('wav')}
              >
                WAV (Lossless)
              </button>
            </div>

            {recorder.format === 'mp3' && (
              <select
                className="glass-input"
                style={{ width: 'auto', minWidth: 110 }}
                value={recorder.bitrate}
                disabled={recorder.isRecording}
                onChange={(e) =>
                  recorder.setBitrate(Number(e.target.value) as RecorderBitrate)
                }
              >
                <option value={320}>320 kbps</option>
                <option value={256}>256 kbps</option>
                <option value={192}>192 kbps</option>
              </select>
            )}
          </div>

          <div className="recorder-meta-grid">
            <div className="form-group">
              <label>Artist</label>
              <input
                type="text"
                className="glass-input"
                placeholder="e.g. Miles Davis"
                value={recorder.artist}
                disabled={recorder.isRecording}
                onChange={(e) => recorder.setArtist(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label>Album / Session</label>
              <input
                type="text"
                className="glass-input"
                placeholder="e.g. Vinyl Rip 1959"
                value={recorder.album}
                disabled={recorder.isRecording}
                onChange={(e) => recorder.setAlbum(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label>Output Folder</label>
            <div className="recorder-device-row">
              <input
                type="text"
                className="glass-input"
                readOnly
                value={recorder.sessionOutputDir || recorder.outputDir || ''}
                title={recorder.sessionOutputDir || recorder.outputDir}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={recorder.isRecording}
                onClick={() => void recorder.pickOutputDir()}
              >
                Browse
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void recorder.openOutputFolder()}
                title="Open output folder"
              >
                <FolderOpen size={13} />
              </Button>
            </div>
          </div>
        </div>

        <div className="glass-card recorder-card">
          <div className="recorder-header-row" style={{ marginBottom: 4 }}>
            <span className="recorder-section-title" style={{ margin: 0 }}>
              Silence Auto-Split (Vinyl Mode)
            </span>
            <label className="recorder-toggle-label">
              <input
                type="checkbox"
                checked={recorder.autoSplit}
                onChange={(e) => recorder.setAutoSplit(e.target.checked)}
              />
              <span>Enabled</span>
            </label>
          </div>

          <div className={`recorder-sliders ${!recorder.autoSplit ? 'disabled' : ''}`}>
            <div className="recorder-slider-row">
              <div className="recorder-slider-head">
                <span>Silence Threshold</span>
                <span>{recorder.thresholdDb} dB</span>
              </div>
              <input
                type="range"
                min={-60}
                max={-15}
                step={1}
                disabled={!recorder.autoSplit}
                value={recorder.thresholdDb}
                onChange={(e) => recorder.setThresholdDb(Number(e.target.value))}
              />
            </div>

            <div className="recorder-slider-row">
              <div className="recorder-slider-head">
                <span>Silence Gap to Split</span>
                <span>{recorder.silenceDurationSec.toFixed(1)} s</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={6.0}
                step={0.5}
                disabled={!recorder.autoSplit}
                value={recorder.silenceDurationSec}
                onChange={(e) => recorder.setSilenceDurationSec(Number(e.target.value))}
              />
            </div>

            <div className="recorder-slider-row">
              <div className="recorder-slider-head">
                <span>Minimum Track Length</span>
                <span>{recorder.minTrackDurationSec} s</span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                step={1}
                disabled={!recorder.autoSplit}
                value={recorder.minTrackDurationSec}
                onChange={(e) => recorder.setMinTrackDurationSec(Number(e.target.value))}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Recorded Tracks List */}
      <div className="glass-card recorder-tracks-card">
        <div className="recorder-header-row" style={{ marginBottom: 8 }}>
          <span className="recorder-section-title" style={{ margin: 0 }}>
            Recorded Tracks ({recorder.recordedTracks.length})
          </span>
          <div className="btn-group">
            {recorder.recordedTracks.length > 0 && (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onQueueForUpload(recorder.recordedTracks)}
                >
                  <Upload size={12} />
                  Queue All for Upload
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={recorder.clearSessionTracks}
                >
                  Clear List
                </Button>
              </>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void recorder.openOutputFolder()}
            >
              <FolderOpen size={12} />
              Open Folder
            </Button>
          </div>
        </div>

        {recorder.recordedTracks.length === 0 ? (
          <div className="recorder-empty">
            No tracks recorded yet. Start playback on your PC or turntable and press{' '}
            <strong>Start Recording</strong>.
          </div>
        ) : (
          <div className="recorder-tracks-list">
            {recorder.recordedTracks.map((track) => {
              const isEditing = editingId === track.id;
              return (
                <div key={track.id} className="recorder-track-row">
                  <span className="recorder-track-num">
                    {String(track.trackNumber).padStart(2, '0')}
                  </span>

                  <div className="recorder-track-main">
                    {isEditing ? (
                      <div className="recorder-rename-inline">
                        <input
                          type="text"
                          className="glass-input"
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename(track.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void commitRename(track.id)}
                          title="Save title & ID3 tag"
                        >
                          <Check size={12} />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="recorder-track-title" title={track.filePath}>
                          {track.title}
                        </div>
                        <div className="recorder-track-sub">{track.fileName}</div>
                      </>
                    )}
                  </div>

                  <span className="recorder-format-badge">
                    {track.format.toUpperCase()}
                  </span>
                  <span className="recorder-track-meta">
                    {formatDurationSec(track.durationSec)}
                  </span>
                  <span className="recorder-track-meta">
                    {formatSize(track.sizeBytes)}
                  </span>

                  <div className="btn-group">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onPlayTrack(track)}
                      title="Play track"
                    >
                      <Play size={12} />
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingId(track.id);
                        setEditingTitle(track.title);
                      }}
                      title="Rename track & update ID3 tag"
                    >
                      <Pencil size={12} />
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onQueueForUpload([track])}
                      title="Send to Upload tab"
                    >
                      <Upload size={12} />
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void recorder.deleteTrack(track.id)}
                      title="Delete file from disk"
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
