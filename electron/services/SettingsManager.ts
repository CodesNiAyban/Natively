import { app } from 'electron';
import fs from 'fs';
import path from 'path';

export interface AudioPreferences {
    inputDeviceId?: string | null;
    outputDeviceId?: string | null;
    useExperimentalSck?: boolean;
}

export interface AppSettings {
    audioPreferences?: AudioPreferences;
    // Only boot-critical or non-encrypted settings should live here.
    // In the future, other non-secret data like 'language' or 'theme' 
    // can be moved here from CredentialsManager to allow early boot access.
    isUndetectable?: boolean;
    disguiseMode?: 'terminal' | 'settings' | 'activity' | 'none';
}

export class SettingsManager {
    private static instance: SettingsManager;
    private settings: AppSettings = {};
    private settingsPath: string;

    private constructor() {
        if (!app.isReady()) {
            throw new Error('[SettingsManager] Cannot initialize before app.whenReady()');
        }
        this.settingsPath = path.join(app.getPath('userData'), 'settings.json');
        this.loadSettings();
    }

    public static getInstance(): SettingsManager {
        if (!SettingsManager.instance) {
            SettingsManager.instance = new SettingsManager();
        }
        return SettingsManager.instance;
    }

    public get<K extends keyof AppSettings>(key: K): AppSettings[K] {
        return this.settings[key];
    }

    public set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
        this.settings[key] = value;
        this.saveSettings();
    }

    public setAudioPreferences(changes: AudioPreferences): AudioPreferences {
        const audioPreferences = { ...this.settings.audioPreferences, ...changes };
        const updated = { ...this.settings, audioPreferences };
        try {
            this.writeSettings(updated);
        } catch {
            throw new Error('Could not save the audio device settings.');
        }
        this.settings = updated;
        return audioPreferences;
    }

    private loadSettings(): void {
        try {
            if (fs.existsSync(this.settingsPath)) {
                const data = fs.readFileSync(this.settingsPath, 'utf8');
                try {
                    const parsed = JSON.parse(data);
                    // Minimal validation to ensure it's an object before assigning
                    if (typeof parsed === 'object' && parsed !== null) {
                        this.settings = parsed;
                        console.log('[SettingsManager] Settings loaded successfully');
                    } else {
                        throw new Error('Settings JSON is not a valid object');
                    }
                } catch (parseError) {
                    console.error('[SettingsManager] Failed to parse settings.json. Continuing with empty settings. Error:', parseError);
                    this.settings = {};
                }
                console.log('[SettingsManager] Settings loaded');
            }
        } catch (e) {
            console.error('[SettingsManager] Failed to read settings file:', e);
            this.settings = {};
        }
    }

    private saveSettings(): void {
        try {
            this.writeSettings(this.settings);
        } catch (e) {
            console.error('[SettingsManager] Failed to save settings:', e);
        }
    }

    private writeSettings(settings: AppSettings): void {
        const temporary = this.settingsPath + '.tmp';
        fs.writeFileSync(temporary, JSON.stringify(settings, null, 2));
        fs.renameSync(temporary, this.settingsPath);
    }
}
