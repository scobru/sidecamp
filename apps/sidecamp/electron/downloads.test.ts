import { describe, it, expect, vi, beforeEach } from "vitest";
import path from "path";
import fs from "fs";

// Define a variable to store the captured handlers
let listHandler: (event: any, root: string, subpath: string) => Promise<any>;
let configSetHandler: (event: any, key: string, value: unknown) => any;

const mockShell = {};

const mockIpcMain = {
	handle: vi.fn((event, handler) => {
		if (event === "fs:list") {
			listHandler = handler;
		}
		if (event === "config:set") configSetHandler = handler;
	}),
	on: vi.fn(),
};

const mockApp = {
	getPath: vi.fn((name) => {
		if (name === "downloads") return "/test/downloads";
		if (name === "music") return "/test/music";
		return "/test/" + name;
	}),
	whenReady: vi.fn().mockResolvedValue(undefined),
	isPackaged: false,
	on: vi.fn(),
	commandLine: { appendSwitch: vi.fn() },
};

class MockBrowserWindow {
	webContents = {
		on: vi.fn(),
		send: vi.fn(),
		openDevTools: vi.fn(),
	};
	loadURL = vi.fn();
	loadFile = vi.fn();
}

vi.mock("electron", () => ({
	app: mockApp,
	ipcMain: mockIpcMain,
	shell: mockShell,
	BrowserWindow: MockBrowserWindow,
	protocol: {
		registerSchemesAsPrivileged: vi.fn(),
		handle: vi.fn(),
	},
	net: { fetch: vi.fn() },
	dialog: { showOpenDialog: vi.fn() },
	Menu: {
		buildFromTemplate: vi.fn(),
		setApplicationMenu: vi.fn(),
	},
	safeStorage: {
		isEncryptionAvailable: vi.fn().mockReturnValue(false),
		encryptString: vi.fn(),
		decryptString: vi.fn(),
	},
	session: {
		defaultSession: {
			setDisplayMediaRequestHandler: vi.fn(),
		},
	},
	desktopCapturer: {
		getSources: vi.fn().mockResolvedValue([]),
	},
}));

vi.spyOn(fs.promises, "readdir").mockResolvedValue([] as any);

describe("Downloads IPC Handlers", () => {
	beforeEach(async () => {
		vi.clearAllMocks();

		// Import main.ts to register handlers
		await import("./main");

		if (!listHandler) throw new Error("List Handler not registered");
	}, 30000);

	it("should allow listing files inside the download directory", async () => {
		const safeRoot = path.join("/test/downloads/Sidecamp");
		const result = await listHandler({}, safeRoot, "");
		expect(result.error).toBeUndefined();
	});

	it("should block listing files outside the download directory", async () => {
		const maliciousPath = "/etc/passwd";
		const result = await listHandler({}, maliciousPath, "");
		expect(result.error).toContain("Access denied");
	});

	it("should list the extra folders saved in Settings, until they are removed", async () => {
		vi.spyOn(fs, "writeFileSync").mockReturnValue(undefined);
		const extra = path.resolve("/test/extra");
		expect((await listHandler({}, extra, "")).error).toContain("Access denied");

		await configSetHandler({}, "folders", [extra]);
		expect((await listHandler({}, extra, "")).error).toBeUndefined();

		await configSetHandler({}, "folders", []);
		expect((await listHandler({}, extra, "")).error).toContain("Access denied");
	});
});
