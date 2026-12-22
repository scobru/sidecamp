import fs from 'fs-extra';
import os from 'os';
import path from 'path';

const CONFIG_DIR = path.join(os.homedir(), '.sidecamp-cli');
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');

export interface CliConfig {
    downloadDir?: string;
}

export function loadConfig(): CliConfig {
    if (!fs.existsSync(CONFIG_PATH)) return {};
    const { server, token, ...config } = fs.readJsonSync(CONFIG_PATH);
    // Erase the TuneCamp login that versions before 0.2.0 saved here.
    if (server || token) fs.writeJsonSync(CONFIG_PATH, config, { spaces: 2 });
    return config;
}

export function downloadDir(config: CliConfig): string {
    return config.downloadDir || path.join(os.homedir(), 'sidecamp-downloads');
}
