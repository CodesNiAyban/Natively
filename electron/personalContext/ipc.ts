import { BrowserWindow, dialog, ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { importPersonalFile } from './DocumentParser';
import type { PersonalContextManager } from './PersonalContextManager';
import { writeSettings } from './ProfileStore';
import { writeFileSync } from 'node:fs';
import type { InterviewAction } from './types';

const filters = [
    { name: 'Supported documents and profiles', extensions: ['pdf', 'docx', 'txt', 'md', 'markdown', 'json'] },
];

function openPath(result: unknown): string | undefined {
    if (Array.isArray(result)) return typeof result[0] === 'string' ? result[0] : undefined;
    if (result && typeof result === 'object' && 'canceled' in result && result.canceled === false &&
        'filePaths' in result && Array.isArray(result.filePaths)) {
        return typeof result.filePaths[0] === 'string' ? result.filePaths[0] : undefined;
    }
}

function savePath(result: unknown): string | undefined {
    if (typeof result === 'string') return result;
    if (result && typeof result === 'object' && 'canceled' in result && result.canceled === false &&
        'filePath' in result && typeof result.filePath === 'string') return result.filePath;
}

export function registerPersonalIPC(manager: PersonalContextManager, sessionContext: () => string): void {
    const handle = (name: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
        const channel = 'personal-intelligence:' + name;
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, listener);
    };
    handle('read', () => manager.read());
    handle('interview-read', () => manager.interviewRead());
    handle('interview-preview', async () => {
        const directory = openPath(await dialog.showOpenDialog({ title: 'Select the interview handoff folder', properties: ['openDirectory'] }));
        if (!directory) return;
        try { return manager.interviewPreview(directory); } catch (error) {
            if (error && typeof error === 'object' && 'code' in error) throw new Error('Cannot read profile.json and answers.json in that folder.');
            throw error;
        }
    });
    handle('interview-change', (_, id, revision, action) => {
        if (typeof id !== 'string' || typeof revision !== 'number' || !action || typeof action !== 'object')
            throw new Error('Invalid interview action.');
        return manager.interviewChange(id, revision, action as InterviewAction);
    });
    handle('interview-export', async () => {
        const {debug, originalPrompt, customPrompt, ...snapshot} = manager.interviewRead();
        const target = savePath(await dialog.showSaveDialog({title: 'Export interview records', defaultPath: 'interview-records.json'}));
        if (!target) return false;
        try {
            writeFileSync(target, JSON.stringify({schema: 'natively.interview.export.v1', ...snapshot}, null, 2), {flag: 'wx', mode: 0o600});
        } catch { throw new Error('Choose a new file in a writable folder.'); }
        return true;
    });
    handle('save', (_, settings, revision) => manager.save(settings, revision));
    handle('status', () => manager.status());
    handle('preview', (_, question, useSession) => {
        if (typeof question !== 'string' || question.length > 4000 || typeof useSession !== 'boolean') {
            throw new Error('Enter a preview question of up to 4,000 characters.');
        }
        const history = useSession && manager.status().sessionOpen ? sessionContext() : '';
        return manager.preview(question, history);
    });
    handle('import', async event => {
        const parent = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.OpenDialogOptions = { title: 'Import Personal Intelligence data', properties: ['openFile'], filters };
        const result: unknown = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
        const file = openPath(result);
        if (!file) return undefined;
        try {
            return await importPersonalFile(file, manager.read().settings.sources);
        } catch (error) {
            // File system errors can contain local paths. Keep them out of IPC error logs.
            if (error && typeof error === 'object' && 'code' in error) throw new Error('Could not read the selected file.');
            throw error;
        }
    });
    handle('export', async event => {
        const parent = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.SaveDialogOptions = {
            title: 'Export Personal Intelligence data', defaultPath: 'personal-intelligence-backup.json',
            filters: [{ name: 'JSON', extensions: ['json'] }],
        };
        const result: unknown = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
        const target = savePath(result);
        if (!target) return false;
        try {
            writeSettings(target, manager.read().settings);
        } catch {
            throw new Error('Could not write the backup to the selected location.');
        }
        return true;
    });
}
