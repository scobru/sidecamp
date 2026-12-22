import { useState, useEffect, useRef, useMemo } from "react";
import {
	Globe,
	Download,
	FolderSync,
	Settings,
	Play,
	Pause,
	X,
	Volume2,
	Music,
	Magnet,
	SkipBack,
	SkipForward,
	Folder,
	FolderPlus,
	ChevronRight,
	PanelLeft,
	Trash2,
	Palette,
	ChevronUp,
	ArrowUpCircle,
	Disc3,
} from "lucide-react";
import { Button } from "./components/Button";
import { ProgressBar } from "./components/ProgressBar";
import { UnifiedLogsViewer, type LogCategory } from "./components/UnifiedLogsViewer";
import { AudioRecorderPanel } from "./components/AudioRecorderPanel";
import { useAudioRecorder } from "./hooks/useAudioRecorder";
import "./index.css";
import logo from "./assets/logo.png";

// Declare global for TypeScript
declare global {
	interface Window {
		electronAPI: any;
	}
}

const parseFolders = (value: string) =>
	value
		.split(/[,;]/)
		.map((f) => f.trim())
		.filter(Boolean);

function App() {
	const [folder, setFolder] = useState("");
	const recorder = useAudioRecorder();
	const [activeTab, setActiveTab] = useState("download");
	const [searchQuery, setSearchQuery] = useState("");
	const [searchResults, setSearchResults] = useState<any[]>([]);
	const [hasSearched, setHasSearched] = useState(false);
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [theme, setTheme] = useState(
		() => localStorage.getItem("theme") || "dark",
	);
	const THEMES = ["dark", "nordic", "nordic-dark", "light", "grey"] as const;
	const cycleTheme = () => {
		const idx = THEMES.indexOf(theme as any);
		const next = THEMES[(idx + 1) % THEMES.length];
		setTheme(next);
	};
	// File browser (downloads + local folders)
	const [browserRoot, setBrowserRoot] = useState("");
	const [browserPath, setBrowserPath] = useState("");
	const [browserEntries, setBrowserEntries] = useState<
		{ name: string; isDir: boolean }[]
	>([]);
	const [newFolderName, setNewFolderName] = useState("");
	const [browserError, setBrowserError] = useState("");
	const [downloadsDir, setDownloadsDir] = useState("");
	const [movingItem, setMovingItem] = useState<{
		root: string;
		path: string;
		name: string;
		isDir: boolean;
	} | null>(null);
	// Per-list search filters
	const [browserSearch, setBrowserSearch] = useState("");
	// Direct Download & Torrent States
	const [downloadSource, setDownloadSource] = useState("soulseek"); // 'soulseek' | 'direct'
	const [directUrl, setDirectUrl] = useState("");
	const [dlLogs, _setDlLogs] = useState<string[]>([]);
	// ~45 call sites append to this; capping here instead of at each one is the
	// only way the array can't grow unbounded over a long session.
	const DL_LOG_CAP = 200;
	const setDlLogs: typeof _setDlLogs = (action) =>
		_setDlLogs((prev) => {
			const next =
				typeof action === "function"
					? (action as (p: string[]) => string[])(prev)
					: action;
			return next.length > DL_LOG_CAP ? next.slice(-DL_LOG_CAP) : next;
		});
	const [dlProgress, setDlProgress] = useState<any>(null);
	const [isDownloading, setIsDownloading] = useState(false);
	const [settingsSaved, setSettingsSaved] = useState(false);
	const [slskUser, setSlskUser] = useState("");
	const [slskPass, setSlskPass] = useState("");
	const [torrentPort, setTorrentPort] = useState<number>(0);
	const [libraryDir, setLibraryDir] = useState<string>("");
	const [activeDownloads, setActiveDownloads] = useState<any[]>(() => {
		try {
			const saved = localStorage.getItem("sidecamp_active_downloads");
			return saved ? JSON.parse(saved) : [];
		} catch {
			return [];
		}
	});

	// Torrent progress rewrites this at ~4Hz per active download and
	// localStorage.setItem is synchronous — persist on a trailing debounce so
	// seeding doesn't block the renderer on every tick. Only the entries matter
	// across restarts (auto-resume), not the last second of progress.
	useEffect(() => {
		const t = setTimeout(() => {
			try {
				localStorage.setItem(
					"sidecamp_active_downloads",
					JSON.stringify(activeDownloads),
				);
			} catch (e) {
				console.error("Failed to save active_downloads:", e);
			}
		}, 1000);
		return () => clearTimeout(t);
	}, [activeDownloads]);
	const [searchSource, setSearchSource] = useState("soulseek"); // 'soulseek' | 'soundcloud' | 'bandcamp' | 'torrent'

	// Built-in Audio Player States
	const [currentPlayback, setCurrentPlayback] = useState<{
		name: string;
		path: string;
	} | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [isSeeking, setIsSeeking] = useState(false);
	const [duration, setDuration] = useState(0);
	const [volume, setVolume] = useState(0.8);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	// Play queue: resolved tracks (src ready to feed <audio>) + current index.
	const [queue, setQueue] = useState<
		{ name: string; src: string; path: string }[]
	>([]);
	const [queueIndex, setQueueIndex] = useState(-1);

	const [update, setUpdate] = useState<{
		currentVersion: string;
		latestVersion: string | null;
		updateAvailable: boolean;
	} | null>(null);
	const [updateDismissed, setUpdateDismissed] = useState(false);

	// Load torrent port from main-process config on startup.
	useEffect(() => {
		window.electronAPI
			.configGet()
			.then((cfg: any) => {
				setTorrentPort(cfg.torrentPort || 0);
				setLibraryDir(cfg.libraryDir || "");
			});
	}, []);

	useEffect(() => {
		// Drop credentials saved by versions that connected to a TuneCamp server.
		for (const key of ["tc_server", "tc_token", "tc_standalone", "auto_upload"])
			localStorage.removeItem(key);

		// Native menu "Go" items / Ctrl+1..5 accelerators
		window.electronAPI.onNavGoto?.((tab: string) => setActiveTab(tab));

		window.electronAPI
			.getDownloadsDir()
			.then((dir: string) => setDownloadsDir(dir || ""));

		// One check per launch — result is cached in the main process.
		window.electronAPI
			.checkForUpdate?.()
			.then(setUpdate)
			.catch(() => {});

		// Listen to download logs and progress
		window.electronAPI.onDownloadLog((msg: string) => {
			setDlLogs((prev) => [
				...prev,
				`[${new Date().toLocaleTimeString()}] ${msg}`,
			]);
		});

		// Torrent progress can fire many times per second and each event re-renders the
		// whole app — cap UI updates at ~4Hz per download. Final events (completed /
		// seeding) always pass so the terminal state lands.
		const lastProgressAt: Record<string, number> = {};
		window.electronAPI.onDownloadProgress((data: any) => {
			const now = Date.now();
			const isFinal = data.seeding || data.progress >= 1;
			if (!isFinal && now - (lastProgressAt[data.id] || 0) < 250) return;
			lastProgressAt[data.id] = now;
			setDlProgress(data);

			setActiveDownloads((prev) => {
				const index = prev.findIndex((d) => d.id === data.id);
				if (index > -1) {
					const updated = [...prev];
					updated[index] = {
						...updated[index],
						infoHash: data.infoHash,
						progress: data.progress,
						speed: data.speed,
						uploadSpeed: data.uploadSpeed,
						downloaded: data.downloaded,
						total: data.total,
						status: data.seeding
							? "seeding"
							: data.progress >= 1
								? "completed"
								: "downloading",
					};
					return updated;
				} else {
					return [
						...prev,
						{
							id: data.id,
							infoHash: data.infoHash,
							name: data.name || `Torrent (${data.id.substring(0, 8)})`,
							source: "torrent",
							status: data.seeding ? "seeding" : "downloading",
							progress: data.progress,
							speed: data.speed,
							uploadSpeed: data.uploadSpeed,
							downloaded: data.downloaded,
							total: data.total,
						},
					];
				}
			});
		});

		const savedFolders = localStorage.getItem("shared_folders") || "";
		setFolder(savedFolders);
		void window.electronAPI.configSet("folders", parseFolders(savedFolders));

		const savedSlskUser = localStorage.getItem("slsk_user") || "";
		setSlskUser(savedSlskUser);
		// password is stored encrypted (OS keychain via safeStorage); decrypt returns
		// legacy plaintext values unchanged
		const storedPass = localStorage.getItem("slsk_pass") || "";
		(async () => {
			const savedSlskPass = storedPass
				? await window.electronAPI.decryptString(storedPass)
				: "";
			setSlskPass(savedSlskPass);

			if (savedSlskUser && savedSlskPass) {
				await window.electronAPI
					.slskConnect(savedSlskUser, savedSlskPass)
					.then((connected: boolean) => {
						if (connected) {
							setDlLogs((prev) => [
								...prev,
								`[${new Date().toLocaleTimeString()}] Auto-connected to Soulseek.`,
							]);
						} else {
							setDlLogs((prev) => [
								...prev,
								`[${new Date().toLocaleTimeString()}] Soulseek auto-connection failed.`,
							]);
						}
					});
			}
		})();

		// Auto-resume pending or active torrents on startup
		const pendingTorrents = activeDownloads.filter(
			(dl) =>
				(dl.source === "torrent" || dl.source === "torrent_search") &&
				dl.magnetUri &&
				(dl.status === "downloading" || dl.status === "seeding"),
		);

		if (pendingTorrents.length > 0) {
			setDlLogs((prev) => [
				...prev,
				`[Torrent] Auto-resuming ${pendingTorrents.length} active torrent download(s)...`,
			]);
			pendingTorrents.forEach((dl) => {
				window.electronAPI
					.torrentDownload(dl.magnetUri, dl.id)
					.then((paths: string[]) => {
						if (paths.length > 0) {
							setActiveDownloads((prev) =>
								prev.map((item) =>
									item.id === dl.id
										? {
												...item,
												status: "completed",
												filePath: paths[0],
												filePaths: paths,
												name: item.name.startsWith("Analyzing")
													? paths[0].split(/[/\\]/).pop() || item.name
													: item.name,
											}
										: item,
								),
							);
						}
					})
					.catch((e: any) => {
						console.error(`Failed to resume torrent ${dl.name}:`, e);
					});
			});
		}
	}, []);

	// Audio Player Controls
	const startPlayback = async (
		name: string,
		src: string,
		displayPath: string,
	) => {
		setCurrentPlayback({ name, path: displayPath });
		setIsPlaying(true);
		// Reset so the previous track's time/duration doesn't linger on the new one.
		setCurrentTime(0);
		setDuration(0);
		setIsSeeking(false);
		if (!audioRef.current) return;
		audioRef.current.src = src;
		// AbortError fires whenever a newer load pre-empts this one (fast skip) — expected, not a real failure.
		audioRef.current.play().catch((e) => {
			if (e.name !== "AbortError") console.error("Playback failed:", e);
		});
	};

	const playAt = (
		tracks: { name: string; src: string; path: string }[],
		index: number,
	) => {
		const t = tracks[index];
		if (!t) return;
		setQueue(tracks);
		setQueueIndex(index);
		startPlayback(t.name, t.src, t.path);
	};

	const playNext = () => {
		if (queueIndex + 1 < queue.length) playAt(queue, queueIndex + 1);
	};

	const playPrev = () => {
		if (queueIndex > 0) playAt(queue, queueIndex - 1);
	};

	const libraryQueueItem = (file: { name: string; path: string }) => ({
		name: file.name.split(/[/\\]/).pop() || file.name,
		src: `media://${encodeURIComponent(file.path)}`,
		path: file.path,
	});

	// Only exempt the renderer from Chromium's background throttling while a track
	// is playing or audio recording is active, so uninterrupted audio in the background
	// doesn't leave the window pegged while idle.
	useEffect(() => {
		window.electronAPI?.setBackgroundThrottling?.(!isPlaying && !recorder.isRecording);
	}, [isPlaying, recorder.isRecording]);

	const togglePlay = () => {
		if (!audioRef.current) return;
		if (isPlaying) {
			audioRef.current.pause();
			setIsPlaying(false);
		} else {
			// AbortError fires whenever a newer load pre-empts this one (fast skip) — expected, not a real failure.
			audioRef.current.play().catch((e) => {
				if (e.name !== "AbortError") console.error("Playback failed:", e);
			});
			setIsPlaying(true);
		}
	};

	const handleClearCategoryLogs = (cat: LogCategory) => {
		if (cat === "all") {
			setDlLogs([]);
		} else if (cat === "library") {
			setDlLogs((prev) => prev.filter((l) => !l.includes("[Library]")));
		} else if (cat === "downloads") {
			setDlLogs((prev) => prev.filter((l) => l.includes("[Library]")));
		}
	};

	const commitSeek = (targetTime: number) => {
		if (!audioRef.current || !isFinite(targetTime)) {
			setIsSeeking(false);
			return;
		}
		// Clamp safely within valid duration bounds.
		// Leave a small buffer before duration so seeking to the very end
		// doesn't trigger an instantaneous premature onEnded cut-off.
		const maxSafe = duration > 1 ? duration - 0.2 : Math.max(0, duration);
		const clamped = Math.max(0, Math.min(targetTime, maxSafe));
		try {
			audioRef.current.currentTime = clamped;
		} catch (err) {
			console.warn("Failed setting audio currentTime:", err);
		}
		setCurrentTime(clamped);
		setIsSeeking(false);

		if (isPlaying && audioRef.current.paused) {
			audioRef.current.play().catch((e) => {
				if (e.name !== "AbortError") console.error("Playback resume failed:", e);
			});
		}
	};

	const handleSeekChange = (time: number) => {
		setCurrentTime(time);
	};

	// Commit from the slider's own value (not state) so a fast drag can't land
	// on a stale position.
	const handleSeekCommit = (e: React.SyntheticEvent<HTMLInputElement>) => {
		const val = parseFloat((e.target as HTMLInputElement).value);
		commitSeek(val);
	};

	const handlePlayerWheel = (e: React.WheelEvent) => {
		if (!audioRef.current || !duration) return;
		e.preventDefault();
		e.stopPropagation();
		const delta = e.deltaY !== 0 ? -Math.sign(e.deltaY) : Math.sign(e.deltaX);
		const step = 5;
		const current = audioRef.current.currentTime || currentTime;
		commitSeek(current + delta * step);
	};

	const handleVolumeChange = (vol: number) => {
		if (!audioRef.current) return;
		audioRef.current.volume = vol;
		setVolume(vol);
	};

	const stopPlayback = () => {
		if (audioRef.current) {
			audioRef.current.pause();
			audioRef.current.src = "";
		}
		setCurrentPlayback(null);
		setIsPlaying(false);
		setCurrentTime(0);
		setDuration(0);
		setQueue([]);
		setQueueIndex(-1);
	};

	const formatTime = (secs: number) => {
		if (!isFinite(secs) || isNaN(secs)) return "0:00";
		const m = Math.floor(secs / 60);
		const s = Math.floor(secs % 60);
		return `${m}:${s < 10 ? "0" : ""}${s}`;
	};

	const loadBrowser = async (root: string, subpath: string) => {
		setBrowserError("");
		setBrowserSearch("");
		const res = await window.electronAPI.listSharedDir(root, subpath);
		if (res.error) {
			setBrowserError(res.error);
			setBrowserEntries([]);
			return;
		}
		setBrowserEntries(res.entries || []);
	};

	const selectBrowserRoot = (root: string) => {
		setBrowserRoot(root);
		setBrowserPath("");
		loadBrowser(root, "");
	};

	const openBrowserFolder = (name: string) => {
		const next = browserPath ? `${browserPath}/${name}` : name;
		setBrowserPath(next);
		loadBrowser(browserRoot, next);
	};

	const browserGoUp = () => {
		if (!browserPath) return;
		const parts = browserPath.split("/").filter(Boolean);
		parts.pop();
		const next = parts.join("/");
		setBrowserPath(next);
		loadBrowser(browserRoot, next);
	};

	const handleCreateFolder = async () => {
		if (!browserRoot || !newFolderName.trim()) return;
		const res = await window.electronAPI.mkdirShared(
			browserRoot,
			browserPath,
			newFolderName,
		);
		if (res.error) {
			setBrowserError(res.error);
			return;
		}
		setNewFolderName("");
		loadBrowser(browserRoot, browserPath);
	};

	const handleDeleteEntry = async (name: string, isDir: boolean) => {
		if (
			!window.confirm(
				`Delete ${isDir ? "folder" : "file"} "${name}"${isDir ? " and all its contents" : ""}? This cannot be undone.`,
			)
		)
			return;
		const res = await window.electronAPI.deleteShared(
			browserRoot,
			browserPath,
			name,
			isDir,
		);
		if (res.error) {
			setBrowserError(res.error);
			return;
		}
		loadBrowser(browserRoot, browserPath);
	};

	const handleMoveHere = async () => {
		if (!movingItem) return;
		const res = await window.electronAPI.moveShared(
			movingItem.root,
			movingItem.path,
			movingItem.name,
			browserRoot,
			browserPath,
		);
		if (res.error) {
			setBrowserError(res.error);
			return;
		}
		setMovingItem(null);
		loadBrowser(browserRoot, browserPath);
	};

	const handleSearch = async () => {
		setHasSearched(true);
		setDlLogs((prev) => [
			...prev,
			`[Search] Starting search for "${searchQuery}" on ${searchSource.toUpperCase()}...`,
		]);
		try {
			let res: any[] = [];
			if (searchSource === "all") {
				const promises = [
					window.electronAPI
						.slskSearch(searchQuery)
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "soulseek" })),
						)
						.catch((e: any) => {
							console.error("Soulseek search failed:", e);
							return [];
						}),
					window.electronAPI
						.searchWeb(searchQuery, "soundcloud")
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "soundcloud" })),
						)
						.catch((e: any) => {
							console.error("SoundCloud search failed:", e);
							return [];
						}),
					window.electronAPI
						.searchWeb(searchQuery, "bandcamp")
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "bandcamp" })),
						)
						.catch((e: any) => {
							console.error("Bandcamp search failed:", e);
							return [];
						}),
					window.electronAPI
						.searchWeb(searchQuery, "torrent")
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "torrent_search" })),
						)
						.catch((e: any) => {
							console.error("Torrent search failed:", e);
							return [];
						}),
					window.electronAPI
						.searchWeb(searchQuery, "archive")
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "archive" })),
						)
						.catch((e: any) => {
							console.error("Archive.org search failed:", e);
							return [];
						}),
					window.electronAPI
						.searchWeb(searchQuery, "youtube")
						.then((res: any[]) =>
							res.map((r: any) => ({ ...r, source: "youtube" })),
						)
						.catch((e: any) => {
							console.error("YouTube search failed:", e);
							return [];
						}),
				];

				const settled = await Promise.allSettled(promises);
				const aggregated: any[] = [];
				settled.forEach((s) => {
					if (s.status === "fulfilled") {
						aggregated.push(...s.value);
					}
				});
				res = aggregated;
			} else if (searchSource === "soulseek") {
				res = await window.electronAPI.slskSearch(searchQuery);
				res = res.map((r) => ({ ...r, source: "soulseek" }));
			} else {
				res = await window.electronAPI.searchWeb(
					searchQuery,
					searchSource,
				);
			}
			setSearchResults(res);
			setDlLogs((prev) => [
				...prev,
				`[Search] Search completed! Found ${res.length} results.`,
			]);
		} catch (err: any) {
			setDlLogs((prev) => [
				...prev,
				`[Search] Error during search: ${err.message || err}`,
			]);
		}
	};

	const handleDownload = async (result: any) => {
		const downloadId = result.id;
		const source = result.source || "soulseek";
		const filename =
			result.title ||
			(result.file && result.file.split(/[/\\]/).pop()) ||
			"Track";

		setActiveDownloads((prev) => [
			...prev,
			{
				id: downloadId,
				name: filename,
				source: source,
				status: "downloading",
				magnetUri: result.url || result.magnetUri,
			},
		]);

		setDlLogs((prev) => [
			...prev,
			`[${source.toUpperCase()}] Starting download of: ${filename}...`,
		]);
		try {
			let filePath = "";
			let resultPaths: string[] = [];
			if (
				source === "soundcloud" ||
				source === "bandcamp" ||
				source === "archive" ||
				source === "youtube"
			) {
				filePath = await window.electronAPI.ytdlpDownload(
					result.url,
					downloadId,
				);
			} else if (source === "torrent_search") {
				resultPaths = await window.electronAPI.torrentDownload(
					result.url,
					downloadId,
				);
				filePath = resultPaths.length > 0 ? resultPaths[0] : "";
			} else {
				filePath = await window.electronAPI.slskDownload(result);
			}
			if (resultPaths.length === 0 && filePath) {
				resultPaths = [filePath];
			}
			setDlLogs((prev) => [
				...prev,
				`[${source.toUpperCase()}] Download completed! Saved to: ${filePath}`,
			]);
			setActiveDownloads((prev) =>
				prev.map((d) =>
					d.id === downloadId
						? {
								...d,
								status: "completed",
								filePath: resultPaths[0] || d.filePath,
								filePaths: resultPaths.length > 0 ? resultPaths : d.filePaths,
							}
						: d,
				),
			);
		} catch (err: any) {
			// The user cancelled; handleCancelTorrent already dropped the row.
			if (isCancelledTorrent(err)) return;
			setDlLogs((prev) => [
				...prev,
				`[${source.toUpperCase()}] Error during download: ${err.message || err}`,
			]);
			setActiveDownloads((prev) =>
				prev.map((d) => (d.id === downloadId ? { ...d, status: "failed" } : d)),
			);
		}
	};

	const handleDirectDownload = async () => {
		if (!directUrl) return;
		setIsDownloading(true);
		setDlProgress(null);
		setDlLogs([]);

		const tempId = "direct_" + Date.now();
		const isTorrent =
			directUrl.startsWith("magnet:?") || directUrl.endsWith(".torrent");

		setActiveDownloads((prev) => [
			...prev,
			{
				id: tempId,
				name: isTorrent ? "Analyzing Torrent..." : directUrl,
				source: isTorrent ? "torrent" : "web",
				status: "downloading",
				magnetUri: isTorrent ? directUrl : undefined,
			},
		]);

		setDlLogs((prev) => [
			...prev,
			`Starting direct download for: ${directUrl}`,
		]);
		try {
			let resultPaths: string[] = [];
			if (isTorrent) {
				setDlLogs((prev) => [
					...prev,
					`Magnet Torrent link detected. Starting download...`,
				]);
				resultPaths = await window.electronAPI.torrentDownload(
					directUrl,
					tempId,
				);
				setDlLogs((prev) => [
					...prev,
					`Torrent download completed! Downloaded ${resultPaths.length} files.`,
				]);
			} else {
				setDlLogs((prev) => [
					...prev,
					`Web URL detected (SoundCloud/Bandcamp/YouTube/etc.). Starting extraction with YT-DLP...`,
				]);
				const singlePath = await window.electronAPI.ytdlpDownload(
					directUrl,
					tempId,
				);
				resultPaths = [singlePath];
				setDlLogs((prev) => [
					...prev,
					`Download completed! File: ${singlePath}`,
				]);
			}

			setActiveDownloads((prev) =>
				prev.map((d) =>
					d.id === tempId ||
					(d.source === "torrent" && d.status === "downloading")
						? {
								...d,
								status: "completed",
								filePath: resultPaths[0] || d.filePath,
								filePaths: resultPaths.length > 0 ? resultPaths : d.filePaths,
								name:
									d.name.startsWith("Analyzing") && resultPaths.length > 0
										? resultPaths[0].split(/[/\\]/).pop()
										: d.name,
							}
						: d,
				),
			);
		} catch (err: any) {
			// The user cancelled; handleCancelTorrent already dropped the row.
			if (isCancelledTorrent(err)) return;
			setDlLogs((prev) => [
				...prev,
				`Error during process: ${err.message || err}`,
			]);
			setActiveDownloads((prev) =>
				prev.map((d) => (d.id === tempId ? { ...d, status: "failed" } : d)),
			);
		} finally {
			setIsDownloading(false);
			setDlProgress(null);
			setDirectUrl("");
		}
	};

	const purgeFailedDownloads = () => {
		setActiveDownloads((prev) => prev.filter((d) => d.status !== "failed"));
	};

	const clearDownloadItem = (id: string) => {
		setActiveDownloads((prev) => prev.filter((d) => d.id !== id));
	};

	const handleStopTorrent = async (infoHash: string) => {
		try {
			await window.electronAPI.removeTorrent(infoHash);
			setActiveDownloads((prev) =>
				prev.map((d) =>
					d.infoHash === infoHash || d.id === infoHash
						? { ...d, status: "failed" }
						: d,
				),
			);
			setDlLogs((prev) => [
				...prev,
				`[Library] Torrent stopped: ${infoHash.substring(0, 8)}...`,
			]);
		} catch (e: any) {
			console.error("Error removing torrent:", e);
		}
	};

	/**
	 * A cancelled download rejects its pending `torrentDownload` call. Electron
	 * wraps the reason in its own message, so match on the substring rather
	 * than comparing. Callers use this to stay quiet instead of reporting a
	 * transfer the user stopped on purpose as a failure.
	 */
	const isCancelledTorrent = (e: any) =>
		String(e?.message || e).includes("TORRENT_CANCELLED");

	/**
	 * Cancel a transfer that is still downloading. Unlike "Stop Seeding" this
	 * drops the row outright — a half-finished torrent the user cancelled is
	 * not a failure to retry, and leaving it listed as one invites a Resume
	 * that restarts exactly what was just stopped.
	 *
	 * Targets `id` before `infoHash`: a torrent cancelled before its metadata
	 * arrived has no infoHash yet, and the main process indexes in-flight
	 * downloads under both.
	 *
	 * Passes `deleteFiles` — the partial data is an unplayable fragment, and
	 * leaving it behind means the next Resume of the same magnet inherits it
	 * silently. "Stop Seeding" deliberately does not pass it: there the files
	 * are a finished download.
	 */
	const handleCancelTorrent = async (dl: any) => {
		const label = dl.name || dl.id;
		if (
			!confirm(
				`Cancel the download of "${label}"?\n\nThe partially downloaded data will be deleted.`,
			)
		)
			return;
		try {
			await window.electronAPI.removeTorrent(dl.id || dl.infoHash, true);
			setDlLogs((prev) => [
				...prev,
				`[Torrent] Download cancelled and partial data deleted: ${label}`,
			]);
		} catch (e: any) {
			console.error("Error cancelling torrent:", e);
			setDlLogs((prev) => [
				...prev,
				`[Torrent] Cancel failed for ${label}: ${e.message || e}`,
			]);
		}
		// Off the list either way: if remove() failed the torrent is in a state
		// the row can no longer act on.
		setActiveDownloads((prev) => prev.filter((d) => d.id !== dl.id));
	};

	const handleResumeTorrent = async (dl: any) => {
		if (!dl.magnetUri) {
			alert("No magnet link available to resume this transfer.");
			return;
		}
		setDlLogs((prev) => [...prev, `[Torrent] Resuming torrent: ${dl.name}...`]);
		setActiveDownloads((prev) =>
			prev.map((d) => (d.id === dl.id ? { ...d, status: "downloading" } : d)),
		);
		try {
			const paths = await window.electronAPI.torrentDownload(
				dl.magnetUri,
				dl.id,
			);
			if (paths.length > 0) {
				setActiveDownloads((prev) =>
					prev.map((d) =>
						d.id === dl.id
							? {
									...d,
									status: "completed",
									filePath: paths[0],
									filePaths: paths,
									name: d.name.startsWith("Analyzing")
										? paths[0].split(/[/\\]/).pop() || d.name
										: d.name,
								}
							: d,
					),
				);
			}
		} catch (e: any) {
			// Cancelling is handled by handleCancelTorrent, which already
			// dropped the row; marking it failed here would resurrect it.
			if (isCancelledTorrent(e)) return;
			setActiveDownloads((prev) =>
				prev.map((d) => (d.id === dl.id ? { ...d, status: "failed" } : d)),
			);
			setDlLogs((prev) => [
				...prev,
				`[Torrent] Resume failed for ${dl.name}: ${e.message || e}`,
			]);
		}
	};

	const handleSaveSettings = async () => {
		localStorage.setItem("slsk_user", slskUser);
		localStorage.setItem(
			"slsk_pass",
			slskPass ? await window.electronAPI.encryptString(slskPass) : "",
		);
		localStorage.setItem("shared_folders", folder);
		await window.electronAPI.configSet("folders", validFolders);
		await window.electronAPI.configSet("torrentPort", torrentPort);
		await window.electronAPI.configSet("libraryDir", libraryDir);

		setDlLogs((prev) => [
			...prev,
			`[${new Date().toLocaleTimeString()}] Connecting to Soulseek...`,
		]);
		const connected = await window.electronAPI.slskConnect(slskUser, slskPass);
		if (connected) {
			setDlLogs((prev) => [
				...prev,
				`[${new Date().toLocaleTimeString()}] Successfully connected to Soulseek.`,
			]);
		} else {
			setDlLogs((prev) => [
				...prev,
				`[${new Date().toLocaleTimeString()}] Soulseek connection failed (check credentials).`,
			]);
		}

		setSettingsSaved(true);
		setTimeout(() => setSettingsSaved(false), 3000);
	};

	const validFolders = parseFolders(folder);
	const libraryLogs = useMemo(
		() => dlLogs.filter((log) => log.includes("[Library]")),
		[dlLogs],
	);

	const activeDownloadsById = useMemo(
		() => new Map(activeDownloads.map((d) => [d.id, d])),
		[activeDownloads],
	);

	const browserView = useMemo(() => {
		const q = browserSearch.toLowerCase().trim();
		const visible = q
			? browserEntries.filter((en) => en.name.toLowerCase().includes(q))
			: browserEntries;
		const isAudio = (n: string) =>
			/\.(mp3|flac|wav|ogg|m4a|mp4|webm)$/i.test(n);
		const audio = visible.filter((en) => !en.isDir && isAudio(en.name));
		const audioIndexMap = new Map<string, number>();
		const browserQueue = audio.map((en, idx) => {
			audioIndexMap.set(en.name, idx);
			return libraryQueueItem({
				name: en.name,
				path: `${browserRoot}${browserPath ? "/" + browserPath : ""}/${en.name}`,
			});
		});
		return { visible, browserQueue, audioIndexMap };
	}, [browserEntries, browserSearch, browserRoot, browserPath]);

	const browserRoots = [
		...(downloadsDir ? [{ label: "Downloads", path: downloadsDir }] : []),
		...validFolders.map((f) => ({
			label: f.split(/[/\\]/).pop() || f,
			path: f,
		})),
	];

	useEffect(() => {
		if (activeTab === "files" && browserRoots.length > 0 && !browserRoot) {
			selectBrowserRoot(browserRoots[0].path);
		}
	}, [activeTab, downloadsDir]);

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
		document.documentElement.style.colorScheme = ["light", "nordic"].includes(
			theme,
		)
			? "light"
			: "dark";
		localStorage.setItem("theme", theme);
	}, [theme]);

	const handleBrowseFolder = async () => {
		const dir = await window.electronAPI.pickFolder();
		if (dir) {
			setFolder((prev) => (prev ? `${prev}, ${dir}` : dir));
		}
	};

	const handleBrowseLibraryDir = async () => {
		const dir = await window.electronAPI.pickFolder();
		if (dir) setLibraryDir(dir);
	};

	const isFixedWorkspace = ["download", "files", "record"].includes(activeTab);

	return (
		<div className="app-container">
			<div className={`sidebar ${sidebarCollapsed ? "collapsed" : ""}`}>
				<div className="logo-container">
					<img src={logo} className="logo-img" alt="Sidecamp Logo" />
					{!sidebarCollapsed && <h1>Sidecamp</h1>}
					<button
						type="button"
						className="sidebar-toggle"
						onClick={() => setSidebarCollapsed((c) => !c)}
						title={sidebarCollapsed ? "Expand" : "Collapse"}
					>
						<PanelLeft size={16} />
					</button>
				</div>

				<nav className="nav-menu">
					<button
						type="button"
						className={`nav-item ${activeTab === "download" ? "active" : ""}`}
						onClick={() => setActiveTab("download")}
						title="Search & Download"
					>
						<span className="icon">
							<Download size={16} />
						</span>
						<span className="nav-label">Search</span>
					</button>
					<button
						type="button"
						className={`nav-item ${activeTab === "files" ? "active" : ""}`}
						onClick={() => setActiveTab("files")}
						title="Local files"
					>
						<span className="icon">
							<Folder size={16} />
						</span>
						<span className="nav-label">Files</span>
					</button>
					<button
						type="button"
						className={`nav-item ${activeTab === "record" ? "active" : ""}`}
						onClick={() => setActiveTab("record")}
						title="Record OS Audio / Vinyl"
					>
						<span className="icon">
							<Disc3 size={16} />
						</span>
						<span className="nav-label">Record</span>
						{recorder.isRecording && (
							<span
								className="rec-dot-pulse"
								style={{ marginLeft: "auto", color: "#ff4d4f" }}
							/>
						)}
					</button>
					<button
						type="button"
						className={`nav-item ${activeTab === "settings" ? "active" : ""}`}
						onClick={() => setActiveTab("settings")}
						title="Settings"
					>
						<span className="icon">
							<Settings size={16} />
						</span>
						<span className="nav-label">Settings</span>
					</button>
				</nav>

				<div className="sidebar-footer">
					<button
						type="button"
						className="theme-selector-btn"
						onClick={cycleTheme}
						title={`Theme: ${theme.toUpperCase()} (Click to cycle)`}
					>
						<Palette size={15} style={{ flexShrink: 0 }} />
						{!sidebarCollapsed && (
							<span className="theme-label" style={{ textTransform: "capitalize" }}>
								{theme.replace("-", " ")}
							</span>
						)}
					</button>
				</div>
			</div>

			<main className="main-content">
				<header className="app-header">
					<div className="app-header-left">
						<h2 className="app-header-title">
							{activeTab === "download" && (
								<>
									<Download size={16} style={{ color: "var(--primary)" }} />
									<span>Search & Download</span>
								</>
							)}
							{activeTab === "files" && (
								<>
									<Folder size={16} style={{ color: "var(--primary)" }} />
									<span>Local Files</span>
								</>
							)}
							{activeTab === "record" && (
								<>
									<Disc3 size={16} style={{ color: "var(--primary)" }} />
									<span>Audio Recorder</span>
								</>
							)}
							{activeTab === "settings" && (
								<>
									<Settings size={16} style={{ color: "var(--text-muted)" }} />
									<span>Settings</span>
								</>
							)}
						</h2>
					</div>
					<div className="app-header-right">
						{activeTab === "download" && (
							<div className="downloader-subtabs">
								<button
									type="button"
									className={`subtab-btn ${downloadSource === "soulseek" ? "active" : ""}`}
									onClick={() => setDownloadSource("soulseek")}
								>
									Platforms
								</button>
								<button
									type="button"
									className={`subtab-btn ${downloadSource === "direct" ? "active" : ""}`}
									onClick={() => setDownloadSource("direct")}
								>
									Direct Link / Torrent
								</button>
							</div>
						)}
						{activeTab === "settings" && (
							<div className="btn-group">
								{settingsSaved && (
									<span
										style={{
											color: "var(--accent)",
											fontSize: "0.78rem",
											fontWeight: 600,
										}}
									>
										✓ Saved
									</span>
								)}
								<Button variant="primary" size="sm" onClick={handleSaveSettings}>
									Save Configuration
								</Button>
							</div>
						)}
					</div>
				</header>

				<div className={`content-area ${isFixedWorkspace ? "workspace-fixed" : ""}`}>
					{update?.updateAvailable && !updateDismissed && (
						<div
							className="glass-card"
							style={{
								display: "flex",
								alignItems: "center",
								gap: "8px",
								padding: "6px 10px",
								flexShrink: 0,
							}}
						>
							<ArrowUpCircle
								size={16}
								style={{ color: "var(--accent, #4ade80)", flexShrink: 0 }}
							/>
							<span style={{ flex: 1, fontSize: "0.8rem" }}>
								Sidecamp <strong>{update.latestVersion}</strong> is available
								(you have {update.currentVersion}).
							</span>
							<Button
								variant="primary"
								size="sm"
								onClick={() => window.electronAPI.openReleasesPage()}
							>
								Download
							</Button>
							<Button
								variant="secondary"
								size="sm"
								onClick={() => setUpdateDismissed(true)}
								title="Dismiss"
							>
								<X size={13} />
							</Button>
						</div>
					)}

					{activeTab === "download" && (
						<div className="download-workspace">
							<div
								className="glass-card search-pane"
								style={{
									flex:
										downloadSource === "soulseek" && searchResults.length > 0
											? "1 1 55%"
											: "0 0 auto",
								}}
							>
								{downloadSource === "soulseek" && (
									<>
										<div className="platform-selector">
											{[
												{ id: "all", label: "All Platforms" },
												{ id: "soulseek", label: "Soulseek" },
												{ id: "soundcloud", label: "SoundCloud" },
												{ id: "bandcamp", label: "Bandcamp" },
												{ id: "torrent", label: "Torrent" },
												{ id: "archive", label: "Archive.org" },
												{ id: "youtube", label: "YouTube" },
											].map((p) => (
												<button
													key={p.id}
													type="button"
													className={`platform-chip ${searchSource === p.id ? "active" : ""}`}
													onClick={() => {
														setSearchSource(p.id);
														setSearchResults([]);
														setHasSearched(false);
													}}
												>
													{p.label}
												</button>
											))}
										</div>

										<div className="search-bar">
											<input
												type="text"
												value={searchQuery}
												onChange={(e) => {
													const val = e.target.value;
													setSearchQuery(val);
													if (!val.trim()) setHasSearched(false);
												}}
												placeholder={
													searchSource === "all"
														? "Search all platforms..."
														: `Search on ${searchSource === "soulseek" ? "Soulseek" : searchSource === "soundcloud" ? "SoundCloud" : searchSource === "bandcamp" ? "Bandcamp" : searchSource === "archive" ? "Archive.org" : searchSource === "youtube" ? "YouTube" : "Torrent"}...`
												}
												className="glass-input search-input"
												onKeyDown={(e) => e.key === "Enter" && handleSearch()}
											/>
											<Button variant="primary" size="sm" onClick={handleSearch}>
												Search
											</Button>
										</div>

										{searchResults.length === 0 && hasSearched && (
											<div
												style={{
													marginTop: "6px",
													fontSize: "0.76rem",
													color: "var(--text-muted)",
												}}
											>
												No results found.
											</div>
										)}

										{searchResults.length > 0 && (
											<div className="search-results-wrap">
												<div className="compact-list">
													{searchResults.map((res, i) => {
														const dl = activeDownloadsById.get(res.id);
														const busy = dl && dl.status === "downloading";
														const name =
															res.title ||
															(res.file && res.file.split(/[/\\]/).pop()) ||
															"Unknown Track";
														return (
															<div
																key={i}
																className="compact-row"
																onDoubleClick={() =>
																	!busy && handleDownload(res)
																}
															>
																<div className="track-card-main">
																	<div
																		className="track-card-title"
																		title={res.file || name}
																	>
																		{name}
																	</div>
																	<div className="track-card-subtitle">
																		{res.source && (
																			<span className="track-card-badge">
																				{res.source}
																			</span>
																		)}
																		{res.bitrate && (
																			<span className="track-card-badge">
																				{res.bitrate}
																			</span>
																		)}
																		{res.size && (
																			<span>
																				{(res.size / 1024 / 1024).toFixed(1)} MB
																			</span>
																		)}
																		{res.user && (
																			<span style={{ opacity: 0.8 }}>
																				• {res.user}
																			</span>
																		)}
																	</div>
																</div>
																<div className="track-card-actions">
																	{busy && dl ? (
																		<span
																			style={{
																				fontSize: "0.72rem",
																				color: "var(--accent)",
																				fontWeight: 600,
																				fontFamily: "var(--tc-font-family-mono)",
																			}}
																		>
																			{((dl.progress || 0) * 100).toFixed(0)}%
																		</span>
																	) : (
																		<button
																			type="button"
																			className="row-action-btn"
																			title="Download"
																			onClick={() => handleDownload(res)}
																		>
																			<Download size={14} />
																		</button>
																	)}
																</div>
															</div>
														);
													})}
												</div>
											</div>
										)}
									</>
								)}

								{downloadSource === "direct" && (
									<div>
										<div
											style={{
												fontSize: "0.76rem",
												color: "var(--text-muted)",
												marginBottom: "6px",
											}}
										>
											Magnet Link (Torrent) or Web URL (SoundCloud, Bandcamp, YouTube, etc.)
										</div>
										<div className="search-bar">
											<input
												type="text"
												value={directUrl}
												onChange={(e) => setDirectUrl(e.target.value)}
												placeholder="magnet:?xt=urn:btih:... or https://soundcloud.com/..."
												className="glass-input search-input"
												disabled={isDownloading}
												onKeyDown={(e) =>
													e.key === "Enter" && handleDirectDownload()
												}
											/>
											<Button
												variant="primary"
												size="sm"
												onClick={handleDirectDownload}
												disabled={isDownloading || !directUrl}
											>
												{isDownloading ? "Downloading..." : "Download"}
											</Button>
										</div>

										{dlProgress && (
											<div style={{ marginTop: "8px" }}>
												<ProgressBar
													progress={dlProgress.progress || 0}
													label={
														dlProgress.id
															? `Downloading: Torrent (${dlProgress.id.substring(0, 8)})`
															: "Downloading..."
													}
													speed={
														dlProgress.speed
															? `${(dlProgress.speed / 1024 / 1024).toFixed(2)} MB/s`
															: undefined
													}
													downloaded={dlProgress.downloaded}
													total={dlProgress.total}
													animated={true}
													showPercent={true}
												/>
											</div>
										)}
									</div>
								)}
							</div>

							<div
								className="glass-card transfers-pane"
								style={{
									flex:
										downloadSource === "soulseek" && searchResults.length > 0
											? "1 1 45%"
											: "1 1 auto",
								}}
							>
								<div className="pane-header">
									<div className="pane-header-title">
										<h3>Transfers</h3>
										<span className="count-pill">{activeDownloads.length}</span>
									</div>
									<Button
										variant="secondary"
										size="sm"
										onClick={purgeFailedDownloads}
									>
										Purge Failed
									</Button>
								</div>

								<div className="transfers-list">
									{activeDownloads.map((dl) => {
										const isDownloading = dl.status === "downloading";
										const isSeeding = dl.status === "seeding";
										const isCompleted = dl.status === "completed";
										const isFailed = dl.status === "failed";
										const progressVal =
											dl.progress ?? (isCompleted || isSeeding ? 1 : 0);
										const speedText =
											isSeeding && dl.uploadSpeed
												? `UL: ${(dl.uploadSpeed / 1024 / 1024).toFixed(1)} MB/s`
												: dl.speed
													? `DL: ${(dl.speed / 1024 / 1024).toFixed(1)} MB/s`
													: undefined;

										return (
											<div key={dl.id} className="transfer-row">
												<div className="transfer-row-top">
													<div
														className={`transfer-name ${isFailed ? "failed" : ""}`}
														title={dl.name}
													>
														<span className="transfer-icon">
															{dl.source === "soulseek" ? (
																<Music size={14} />
															) : dl.source === "torrent" ||
																dl.source === "torrent_search" ? (
																<Magnet size={14} />
															) : (
																<Globe size={14} />
															)}
														</span>
														<span className="transfer-title-text">{dl.name}</span>
														{isFailed && (
															<span className="transfer-badge failed">FAILED</span>
														)}
														{isDownloading && (
															<span className="transfer-badge downloading">
																DOWNLOADING
															</span>
														)}
														{isSeeding && (
															<span className="transfer-badge seeding">SEEDING</span>
														)}
														{isCompleted && (
															<span className="transfer-badge completed">
																COMPLETED
															</span>
														)}
													</div>
													<div className="transfer-actions">
														{isSeeding && (
															<Button
																variant="secondary"
																size="sm"
																onClick={() =>
																	handleStopTorrent(dl.infoHash || dl.id)
																}
															>
																Stop Seeding
															</Button>
														)}
														{isDownloading && (
															<Button
																variant="secondary"
																size="sm"
																onClick={() => handleCancelTorrent(dl)}
															>
																Cancel
															</Button>
														)}
														{(isFailed || isDownloading) && dl.magnetUri && (
															<Button
																variant="primary"
																size="sm"
																onClick={() => handleResumeTorrent(dl)}
															>
																Resume
															</Button>
														)}
														{(isFailed || isCompleted) && (
															<Button
																variant="secondary"
																size="sm"
																onClick={() => clearDownloadItem(dl.id)}
															>
																Clear
															</Button>
														)}
													</div>
												</div>

												{(isDownloading ||
													isSeeding ||
													dl.progress !== undefined) && (
													<ProgressBar
														progress={progressVal}
														indeterminate={
															isDownloading && dl.progress === undefined
														}
														speed={speedText}
														downloaded={dl.downloaded}
														total={dl.total}
														animated={isDownloading}
														showPercent={true}
													/>
												)}
											</div>
										);
									})}

									{activeDownloads.length === 0 && (
										<div className="empty-inline">
											No active or failed transfers.
										</div>
									)}
								</div>
							</div>
						</div>
					)}

					{activeTab === "files" && (
						<div className="glass-card browser-pane">
							{browserRoots.length === 0 ? (
								<div className="empty-inline">
									No folders yet. Add local folders in Settings.
								</div>
							) : (
								<>
									<div className="browser-toolbar-top">
										<div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
											{browserRoots.map((r, i) => {
												const isRootActive = browserRoot === r.path;
												return (
													<button
														key={i}
														type="button"
														title={r.path}
														className={`platform-chip ${isRootActive ? "active" : ""}`}
														onClick={() => selectBrowserRoot(r.path)}
													>
														<Folder size={13} /> {r.label}
													</button>
												);
											})}
										</div>
										{browserRoot && (
											<div className="browser-breadcrumb">
												<Button
													variant="secondary"
													size="sm"
													onClick={browserGoUp}
													disabled={!browserPath}
												>
													<ChevronUp size={12} /> Up
												</Button>
												<span
													style={{
														fontFamily: "var(--tc-font-family-mono)",
														overflow: "hidden",
														textOverflow: "ellipsis",
														whiteSpace: "nowrap",
													}}
												>
													{browserRoot.split(/[/\\]/).pop() || browserRoot}
													{browserPath
														? " / " + browserPath.replace(/\//g, " / ")
														: ""}
												</span>
											</div>
										)}
									</div>

									{browserRoot && (
										<>
											<div className="browser-toolbar-actions">
												<input
													type="text"
													value={browserSearch}
													onChange={(e) => setBrowserSearch(e.target.value)}
													placeholder="Filter in this folder…"
													className="glass-input"
													style={{ flex: 1 }}
												/>
												<input
													type="text"
													value={newFolderName}
													onChange={(e) => setNewFolderName(e.target.value)}
													placeholder="New subfolder..."
													className="glass-input"
													style={{ width: "185px" }}
													onKeyDown={(e) =>
														e.key === "Enter" && handleCreateFolder()
													}
												/>
												<Button
													variant="primary"
													size="sm"
													onClick={handleCreateFolder}
													disabled={!newFolderName.trim()}
												>
													<FolderPlus size={13} /> Create
												</Button>
											</div>

											{movingItem && (
												<div
													className="inline-notice"
													style={{
														background: "color-mix(in srgb, var(--primary) 12%, transparent)",
														color: "var(--text-main)",
													}}
												>
													<span>
														Moving <strong>{movingItem.name}</strong> — navigate to
														destination
													</span>
													<div className="btn-group">
														<Button
															variant="primary"
															size="sm"
															onClick={handleMoveHere}
														>
															Move here
														</Button>
														<Button
															variant="secondary"
															size="sm"
															onClick={() => setMovingItem(null)}
														>
															Cancel
														</Button>
													</div>
												</div>
											)}

											{browserError && (
												<div
													className="inline-notice"
													style={{ color: "var(--danger)" }}
												>
													{browserError}
												</div>
											)}

											<div className="compact-list">
												{(() => {
													const { visible, browserQueue, audioIndexMap } =
														browserView;
													return visible.map((en, i) => {
														const audioIdx = !en.isDir
															? audioIndexMap.get(en.name)
															: undefined;
														const canPlay = audioIdx !== undefined;
														return (
															<div key={i} className="compact-row">
																<div
																	onClick={() =>
																		en.isDir
																			? openBrowserFolder(en.name)
																			: canPlay && playAt(browserQueue, audioIdx)
																	}
																	title={
																		en.isDir
																			? "Open folder"
																			: canPlay
																				? "Play"
																				: undefined
																	}
																	style={{
																		display: "flex",
																		alignItems: "center",
																		gap: "8px",
																		flex: 1,
																		minWidth: 0,
																		cursor:
																			en.isDir || canPlay ? "pointer" : "default",
																	}}
																>
																	<span
																		className={`browser-entry-icon ${en.isDir ? "dir" : ""}`}
																	>
																		{en.isDir ? (
																			<Folder size={13} />
																		) : (
																			<Music size={13} />
																		)}
																	</span>
																	<span
																		style={{
																			flex: 1,
																			color: "var(--text-main)",
																			fontSize: "0.82rem",
																			fontWeight: en.isDir ? 600 : 400,
																			whiteSpace: "nowrap",
																			overflow: "hidden",
																			textOverflow: "ellipsis",
																		}}
																	>
																		{en.name}
																	</span>
																	{en.isDir && (
																		<ChevronRight
																			size={14}
																			color="var(--text-muted)"
																			style={{ flexShrink: 0 }}
																		/>
																	)}
																</div>
																<div className="track-card-actions">
																	<button
																		type="button"
																		onClick={() =>
																			setMovingItem({
																				root: browserRoot,
																				path: browserPath,
																				name: en.name,
																				isDir: en.isDir,
																			})
																		}
																		title={`Move ${en.isDir ? "folder" : "file"}`}
																		className="row-action-btn"
																	>
																		<FolderSync size={13} />
																	</button>
																	<button
																		type="button"
																		onClick={() =>
																			handleDeleteEntry(en.name, en.isDir)
																		}
																		title={`Delete ${en.isDir ? "folder" : "file"}`}
																		className="row-action-btn"
																		style={{ color: "var(--danger)" }}
																	>
																		<Trash2 size={13} />
																	</button>
																</div>
															</div>
														);
													});
												})()}
												{browserEntries.length === 0 && (
													<div className="empty-inline">Empty folder.</div>
												)}
											</div>
										</>
									)}
								</>
							)}
						</div>
					)}

					{activeTab === "record" && (
						<AudioRecorderPanel
							recorder={recorder}
							onPlayTrack={(track) => {
								const items = recorder.recordedTracks.map((t) =>
									libraryQueueItem({ name: t.fileName, path: t.filePath }),
								);
								const idx = recorder.recordedTracks.findIndex(
									(t) => t.id === track.id,
								);
								playAt(items, Math.max(0, idx));
							}}
						/>
					)}

					{activeTab === "settings" && (
						<div className="settings-stack">
							{/* Card 1: Sources & Storage */}
							<div className="glass-card">
								<div className="settings-card-header">
									<h3>Sources & Storage</h3>
								</div>
								<div className="settings-grid-2" style={{ marginBottom: "0.7rem" }}>
									<div className="form-group">
										<label>Soulseek Username</label>
										<input
											type="text"
											value={slskUser}
											onChange={(e) => setSlskUser(e.target.value)}
											placeholder="Your Soulseek username"
											className="glass-input"
										/>
									</div>
									<div className="form-group">
										<label>Soulseek Password</label>
										<input
											type="password"
											value={slskPass}
											onChange={(e) => setSlskPass(e.target.value)}
											placeholder="Your Soulseek password"
											className="glass-input"
										/>
									</div>
								</div>

								<div
									style={{
										display: "flex",
										gap: "10px",
										alignItems: "flex-end",
										marginBottom: "0.7rem",
									}}
								>
									<div className="form-group" style={{ marginBottom: 0 }}>
										<label>Torrent Port</label>
										<input
											type="number"
											value={torrentPort || ""}
											onChange={(e) =>
												setTorrentPort(
													e.target.value ? parseInt(e.target.value) : 0,
												)
											}
											placeholder="0"
											title="0 = random, useful with VPN port forwarding"
											className="glass-input"
											style={{ width: "110px" }}
										/>
									</div>
									<div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
										<label>
											Sidecamp Library Folder (restart required after change)
										</label>
										<div style={{ display: "flex", gap: "6px" }}>
											<input
												type="text"
												value={libraryDir}
												onChange={(e) => setLibraryDir(e.target.value)}
												placeholder="Default: Music folder"
												className="glass-input"
												style={{ flex: 1 }}
											/>
											<Button
												variant="secondary"
												size="sm"
												onClick={handleBrowseLibraryDir}
											>
												<Folder size={13} /> Browse
											</Button>
											{libraryDir && (
												<Button
													variant="secondary"
													size="sm"
													onClick={() => setLibraryDir("")}
												>
													Reset
												</Button>
											)}
										</div>
									</div>
								</div>

								<div className="form-group">
									<label>Local Folders shown in Files (comma-separated)</label>
									<div style={{ display: "flex", gap: "6px" }}>
										<input
											type="text"
											value={folder}
											onChange={(e) => setFolder(e.target.value)}
											placeholder="Example: D:\Music, C:\Downloads"
											className="glass-input"
											style={{ flex: 1 }}
										/>
										<Button
											variant="secondary"
											size="sm"
											onClick={handleBrowseFolder}
										>
											<Folder size={13} /> Browse
										</Button>
									</div>
								</div>
							</div>

							{/* Card 2: Unified Logs */}
							<UnifiedLogsViewer
								libraryLogs={libraryLogs}
								dlLogs={dlLogs}
								onClearCategory={handleClearCategoryLogs}
							/>

							{/* Card 3: Compact About Strip */}
							<div className="glass-card">
								<div
									style={{
										display: "flex",
										alignItems: "center",
										justifyContent: "space-between",
										gap: "12px",
										marginBottom: "8px",
									}}
								>
									<div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
										<img
											src={logo}
											alt="Sidecamp"
											style={{
												width: "32px",
												height: "32px",
												borderRadius: "6px",
												flexShrink: 0,
											}}
										/>
										<div style={{ minWidth: 0 }}>
											<div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
												Sidecamp v{update?.currentVersion ?? "…"}
											</div>
											<div
												style={{
													fontSize: "0.75rem",
													color: "var(--text-muted)",
												}}
											>
												Search, download and record music (Soulseek, BitTorrent, yt-dlp, Internet Archive).
											</div>
										</div>
									</div>
									{update?.updateAvailable ? (
										<Button
											variant="primary"
											size="sm"
											onClick={() => window.electronAPI.openReleasesPage()}
										>
											Update to {update.latestVersion}
										</Button>
									) : (
										<Button
											variant="secondary"
											size="sm"
											onClick={() =>
												window.electronAPI.checkForUpdate().then(setUpdate)
											}
										>
											Check for updates
										</Button>
									)}
								</div>
								<div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
									{[
										"Electron",
										"React 19",
										"TypeScript",
										"Vite",
										"Soulseek",
										"WebTorrent",
										"yt-dlp",
										"node-id3",
									].map((t) => (
										<span key={t} className="track-card-badge">
											{t}
										</span>
									))}
								</div>
							</div>
						</div>
					)}
				</div>

				{/* Audio Player Bar — flex-pinned footer of main-content, outside .content-area */}
				{currentPlayback && (
					<div className="audio-player-bar">
						<div className="player-info">
							<span className="player-track-icon">
								<Music size={15} />
							</span>
							<div className="player-track-details">
								<span className="player-track-title" title={currentPlayback.name}>
									{currentPlayback.name}
								</span>
								<span className="player-track-path">
									{queue.length > 1
										? `Track ${queueIndex + 1} of ${queue.length}`
										: "Local Media"}
								</span>
							</div>
						</div>

						<div className="player-controls-center">
							<div className="player-buttons">
								{queue.length > 1 && (
									<button
										type="button"
										className="player-btn"
										onClick={playPrev}
										disabled={queueIndex <= 0}
										title="Previous"
										style={{ opacity: queueIndex <= 0 ? 0.4 : 1 }}
									>
										<SkipBack size={13} />
									</button>
								)}
								<button
									type="button"
									className="player-btn toggle-play"
									onClick={togglePlay}
								>
									{isPlaying ? (
										<Pause size={14} />
									) : (
										<Play size={14} style={{ marginLeft: "1px" }} />
									)}
								</button>
								{queue.length > 1 && (
									<button
										type="button"
										className="player-btn"
										onClick={playNext}
										disabled={queueIndex + 1 >= queue.length}
										title="Next"
										style={{
											opacity: queueIndex + 1 >= queue.length ? 0.4 : 1,
										}}
									>
										<SkipForward size={13} />
									</button>
								)}
							</div>

							<div className="player-seeker" onWheel={handlePlayerWheel}>
								<span className="time-display">{formatTime(currentTime)}</span>
								<input
									type="range"
									min="0"
									max={duration || 100}
									value={duration ? Math.min(currentTime, duration) : 0}
									disabled={!duration}
									onPointerDown={() => {
										setIsSeeking(true);
									}}
									onChange={(e) => {
										handleSeekChange(parseFloat(e.target.value));
									}}
									onPointerUp={handleSeekCommit}
									onPointerCancel={handleSeekCommit}
									onLostPointerCapture={handleSeekCommit}
									className="seeker-slider"
								/>
								<span className="time-display">{formatTime(duration)}</span>
							</div>
						</div>

						<div className="player-controls-right">
							<span className="volume-icon">
								<Volume2 size={13} />
							</span>
							<input
								type="range"
								min="0"
								max="1"
								step="0.05"
								value={volume}
								onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
								className="volume-slider"
							/>
							<button
								type="button"
								className="player-btn stop-play"
								onClick={stopPlayback}
								title="Close Player"
							>
								<X size={14} />
							</button>
						</div>
					</div>
				)}
			</main>

			<audio
				ref={audioRef}
				style={{ display: "none" }}
				onError={() => {
					const el = audioRef.current;
					if (!el || !el.src) return;
					// MEDIA_ERR_ABORTED (1) fires when seeking supersedes an in-flight fetch.
					// This is normal browser behavior and must NOT reset or abort playback.
					if (el.error && el.error.code === 1) {
						return;
					}
					console.error("Playback failed:", el.error);
				}}
				onTimeUpdate={() => {
					if (!audioRef.current || isSeeking) return;
					const t = audioRef.current.currentTime;
					// whole-second granularity: skips ~3 of 4 timeupdate re-renders of the whole
					// app; every readout is second- or percent-based so nothing visible changes
					setCurrentTime((prev) =>
						Math.floor(prev) === Math.floor(t) ? prev : t,
					);
				}}
				onDurationChange={() => {
					// Network/live streams report Infinity or NaN — treat those as "unknown" (0)
					// instead of poisoning the seeker (max/value) and the time readout.
					if (audioRef.current) {
						const d = audioRef.current.duration;
						setDuration(isFinite(d) ? d : 0);
					}
				}}
				onEnded={() => {
					if (audioRef.current && duration > 0) {
						const remaining = duration - audioRef.current.currentTime;
						if (remaining > 2) {
							// Premature end triggered (e.g. slight mismatch between file container and stream duration)
							return;
						}
					}
					if (queueIndex + 1 < queue.length) playNext();
					else stopPlayback();
				}}
			/>
		</div>
	);
}

export default App;
