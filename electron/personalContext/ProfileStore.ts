import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { livePreferences, preferencePresets } from './defaults';
import {
    categories, companyFields, personalFields, preferenceFields, DEFAULT_BUDGET,
    MAX_BUDGET, MIN_BUDGET, MAX_FIELD, MAX_RECORDS, MAX_SOURCE,
    type KnowledgeSource, type PersonalSettings, type PersonalSnapshot, type Profile,
} from './types';

export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;

export function defaultSettings(): PersonalSettings {
    return {
        version: 1, enabled: true, budget: DEFAULT_BUDGET,
        personalId: null, companyId: null, profiles: [], companies: [], sources: [],
        preferences: { ...preferencePresets['Live interview'] },
    };
}

function invalid(): never {
    throw new Error('Invalid Personal Intelligence data. Check the file format and field limits.');
}

export function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
    return value as Record<string, unknown>;
}

function string(value: unknown, max: number): string {
    if (typeof value !== 'string' || value.length > max) invalid();
    return value;
}

function name(value: unknown): string {
    const result = string(value, 160).trim();
    if (!result) invalid();
    return result;
}

function boolean(value: unknown): boolean {
    if (typeof value !== 'boolean') invalid();
    return value;
}

function id(value: unknown): string {
    const result = string(value, 80);
    if (!/^[\w-]+$/.test(result)) invalid();
    return result;
}

export function fields<T extends Record<string, string>>(value: unknown, labels: T): Partial<Record<keyof T, string>> {
    const data = record(value);
    const output: Partial<Record<keyof T, string>> = {};
    for (const key of Object.keys(labels) as (keyof T & string)[]) {
        if (Object.hasOwn(data, key)) output[key] = string(data[key], MAX_FIELD);
    }
    return output;
}

function profiles<T extends Record<string, string>>(value: unknown, labels: T) {
    return entries(value, item => ({ id: id(item.id), name: name(item.name), fields: fields(item.fields, labels) }));
}

function entries<T extends { id: string }>(value: unknown, decode: (item: Record<string, unknown>) => T): T[] {
    if (!Array.isArray(value) || value.length > MAX_RECORDS) invalid();
    const result = value.map(item => decode(record(item)));
    if (new Set(result.map(item => item.id)).size !== result.length) invalid();
    return result;
}

function selected<T>(value: unknown, options: Profile<T>[]): string | null {
    if (value === null) return null;
    const selection = id(value);
    if (!options.some(option => option.id === selection)) invalid();
    return selection;
}

function source(item: Record<string, unknown>, companies: PersonalSettings['companies']): KnowledgeSource {
    const category = categories.find(candidate => candidate === item.category);
    if (!category) invalid();
    const digest = item.digest === undefined ? undefined : string(item.digest, 64);
    if (digest !== undefined && !/^[a-f0-9]{64}$/.test(digest)) invalid();
    const companyId = selected(item.companyId, companies);
    if (!companyId && (category === 'Company research' || category === 'Job description')) {
        throw new Error('Assign company research and job descriptions to a company profile.');
    }
    return {
        id: id(item.id), name: name(item.name), text: string(item.text, MAX_SOURCE),
        enabled: boolean(item.enabled), category, companyId, digest,
    };
}

export function validateSettings(value: unknown): PersonalSettings {
    const data = record(value);
    const budget = data.budget;
    if (data.version !== 1 || typeof budget !== 'number' || !Number.isInteger(budget) ||
        budget < MIN_BUDGET || budget > MAX_BUDGET) invalid();
    const personal = profiles(data.profiles, personalFields);
    const companies = profiles(data.companies, companyFields);
    return {
        version: 1, enabled: boolean(data.enabled), budget, profiles: personal, companies,
        personalId: selected(data.personalId, personal), companyId: selected(data.companyId, companies),
        sources: entries(data.sources, item => source(item, companies)),
        preferences: fields(data.preferences, preferenceFields),
    };
}

export function parseSettings(data: string): PersonalSettings {
    let value: unknown;
    try { value = JSON.parse(data); } catch { invalid(); }
    const settings = validateSettings(value);
    settings.preferences = livePreferences(settings.preferences);
    return settings;
}

export function writeSettings(file: string, settings: PersonalSettings): void {
    const data = JSON.stringify(settings, null, 2);
    if (Buffer.byteLength(data) > MAX_BACKUP_BYTES) throw new Error('Personal Intelligence storage exceeds 32 MB.');
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
        writeFileSync(temporary, data, { mode: 0o600, flag: 'wx' });
        renameSync(temporary, file);
    } finally {
        rmSync(temporary, { force: true });
    }
}

export class ProfileStore {
    private snapshot: PersonalSnapshot = { settings: defaultSettings(), revision: 0, recovered: false };

    constructor(private readonly file: string) {
        try {
            if (!existsSync(file)) return;
            if (statSync(file).size > MAX_BACKUP_BYTES) invalid();
            this.snapshot.settings = parseSettings(readFileSync(file, 'utf8'));
        } catch {
            this.snapshot.settings.enabled = false;
            this.snapshot.recovered = true;
        }
    }

    read(): PersonalSnapshot {
        return this.snapshot;
    }

    save(input: unknown, revision: unknown): PersonalSnapshot {
        if (revision !== this.snapshot.revision) throw new Error('Settings changed in another window. Reload before saving.');
        const settings = validateSettings(input);
        writeSettings(this.file, settings);
        this.snapshot = { settings, revision: this.snapshot.revision + 1, recovered: false };
        return this.snapshot;
    }
}
