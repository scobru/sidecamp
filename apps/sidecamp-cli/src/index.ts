#!/usr/bin/env node
import { Command } from 'commander';
import path from 'path';
import fs from 'fs-extra';
import { loadConfig, downloadDir } from './config.js';
import { YtdlpService } from '../../sidecamp/electron/providers/ytdlp.js';
import { TorrentService } from '../../sidecamp/electron/providers/torrent.js';
import { SoulseekService } from '../../sidecamp/electron/providers/soulseek.js';
import {
    searchSoundCloud,
    searchBandcamp,
    searchArchiveOrg,
    searchTorrents,
} from '../../sidecamp/electron/providers/search.js';

function extractString(val: any): string {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'number') return String(val);
    if (typeof val === 'object') {
        if (val.name) return String(val.name);
        if (val.title) return String(val.title);
    }
    return String(val);
}

const program = new Command();
program.name('sidecamp').description('Search and download music from the command line.');

program
    .command('search <query>')
    .description('Search a source: youtube (default), soundcloud, bandcamp, archive, torrent')
    .option('-s, --source <source>', 'source to search', 'youtube')
    .action(async (query, opts) => {
        const results = await runSearch(opts.source, query);
        console.table(results.map(r => ({
            title: extractString(r.title),
            artist: extractString(r.artist),
            source: r.source,
            url: r.url || r.id
        })));
    });

program
    .command('get <query>')
    .description('Search and download the top result')
    .option('-s, --source <source>', 'source: youtube, soundcloud, bandcamp, archive, torrent, soulseek', 'youtube')
    .action(async (query, opts) => {
        const config = loadConfig();
        const dir = downloadDir(config);
        fs.ensureDirSync(dir);

        if (opts.source === 'soulseek') {
            const soulseek = new SoulseekService(dir, dir);
            const connected = await soulseek.connect();
            if (!connected) throw new Error('Soulseek connect failed — set SLSK_USER/SLSK_PASS env vars');
            const results = await soulseek.search(query);
            if (!results.length) throw new Error('No Soulseek results');
            const filePath = await soulseek.download(results[0]);
            console.log(`Downloaded: ${filePath}`);
            return;
        }

        if (opts.source === 'torrent') {
            const [hit] = await searchTorrents(query);
            if (!hit) throw new Error('No torrent results');
            const torrent = new TorrentService(dir);
            torrent.on('log', (msg: string) => console.log(msg));
            const files = await torrent.download(hit.url);
            console.log(`Downloaded:\n${files.join('\n')}`);
            return;
        }

        // youtube, soundcloud, bandcamp, archive all resolve to a URL that yt-dlp can rip
        const [hit] = await runSearch(opts.source, query);
        if (!hit) throw new Error(`No ${opts.source} results`);
        const ytdlp = new YtdlpService(dir, path.join(dir, 'bin'));
        ytdlp.on('log', (msg: string) => console.log(msg));
        const filePath = await ytdlp.download(hit.url);
        console.log(`Downloaded: ${filePath}`);
    });

program
    .command('downloads')
    .description('List local files in your sidecamp download directory')
    .action(async () => {
        const config = loadConfig();
        const dir = downloadDir(config);
        if (!fs.existsSync(dir)) {
            console.log(`Download directory ${dir} does not exist.`);
            return;
        }
        const files = await fs.readdir(dir);
        const fileList = [];
        for (const file of files) {
            const full = path.join(dir, file);
            const stat = await fs.stat(full);
            if (stat.isFile()) {
                fileList.push({
                    name: file,
                    sizeMB: (stat.size / (1024 * 1024)).toFixed(2) + ' MB',
                    modified: stat.mtime.toLocaleString()
                });
            }
        }
        if (!fileList.length) {
            console.log('No downloaded files found.');
            return;
        }
        console.table(fileList);
    });

async function runSearch(source: string, query: string): Promise<any[]> {
    switch (source) {
        case 'youtube': {
            const ytdlp = new YtdlpService('', '');
            return ytdlp.search(query);
        }
        case 'soundcloud':
            return searchSoundCloud(query);
        case 'bandcamp':
            return searchBandcamp(query);
        case 'archive':
            return searchArchiveOrg(query);
        case 'torrent':
            return searchTorrents(query);
        default:
            throw new Error(`Unknown source: ${source}`);
    }
}

if (process.argv.length <= 2) {
    program.outputHelp();
} else {
    program.parseAsync(process.argv).catch(err => {
        console.error(`Error: ${err.message}`);
        process.exit(1);
    });
}
