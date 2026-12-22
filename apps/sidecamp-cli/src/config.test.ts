import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

vi.mock('fs-extra');
vi.mock('os', () => ({
    default: {
        homedir: vi.fn(() => '/mock/home')
    }
}));

import { loadConfig, downloadDir } from './config';

describe('config', () => {
    const mockHomedir = '/mock/home';
    const mockConfigDir = path.join(mockHomedir, '.sidecamp-cli');
    const mockConfigPath = path.join(mockConfigDir, 'config.json');

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('loadConfig', () => {
        it('should return empty object if config file does not exist', () => {
            vi.mocked(fs.existsSync).mockReturnValue(false);
            const config = loadConfig();
            expect(config).toEqual({});
            expect(fs.existsSync).toHaveBeenCalledWith(mockConfigPath);
            expect(fs.readJsonSync).not.toHaveBeenCalled();
        });

        it('returns the saved config without rewriting it', () => {
            vi.mocked(fs.existsSync).mockReturnValue(true);
            vi.mocked(fs.readJsonSync).mockReturnValue({ downloadDir: '/music' });

            expect(loadConfig()).toEqual({ downloadDir: '/music' });
            expect(fs.writeJsonSync).not.toHaveBeenCalled();
        });

        it('erases a TuneCamp login left by an older version', () => {
            vi.mocked(fs.existsSync).mockReturnValue(true);
            vi.mocked(fs.readJsonSync).mockReturnValue({ server: 'http://localhost', token: 'secret', downloadDir: '/music' });

            expect(loadConfig()).toEqual({ downloadDir: '/music' });
            expect(fs.writeJsonSync).toHaveBeenCalledWith(mockConfigPath, { downloadDir: '/music' }, { spaces: 2 });
        });
    });

    describe('downloadDir', () => {
        it('should return configured downloadDir if set', () => {
            const result = downloadDir({ downloadDir: '/custom/downloads' });
            expect(result).toBe('/custom/downloads');
        });

        it('should return default download directory if not set', () => {
            const result = downloadDir({});
            expect(result).toBe(path.join(mockHomedir, 'sidecamp-downloads'));
        });
    });
});
