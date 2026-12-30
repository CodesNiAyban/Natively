import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { dataset, digest, field, liveInterviewPrompt, readHandoff } from './Handoff';
import { MAX_FIELD, type InterviewAction, type InterviewOptions, type InterviewPreview, type InterviewRecord, type InterviewSnapshot } from './types';

type Handoff = ReturnType<typeof readHandoff>;
type State = { instruction: string; revision: number; preferences: string };
type Row = { id: string; body: string | null; original: string };
const defaults: InterviewOptions = { enabled: true, fallback: false };

// A separate file keeps the meeting schema, vec tables and legacy JSON backups independent.
export class InterviewStore {
    private connection?: Database.Database;
    private staged?: { profile: string; revision: number; token: string; data: Handoff };

    constructor(readonly file: string) {}

    private database(create = false) {
        if (this.connection) return this.connection;
        if (!create && !existsSync(this.file)) return;
        const db = new Database(this.file);
        const version = db.pragma('user_version', {simple: true});
        if (version === 0 && create) {
            db.transaction(() => db.exec(
                'CREATE TABLE interviews(dataset TEXT, profile TEXT, instruction TEXT NOT NULL, preferences TEXT NOT NULL, ' +
                'revision INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(dataset,profile));' +
                'CREATE TABLE evidence(dataset TEXT, profile TEXT, id TEXT, original TEXT NOT NULL, body TEXT, ' +
                'PRIMARY KEY(dataset,profile,id)); PRAGMA user_version=1;'
            ))();
        } else if (version !== 1) {
            db.close();
            throw new Error('Unsupported interview database version.');
        }
        db.pragma('secure_delete=ON');
        this.connection = db;
        return db;
    }

    close() { this.connection?.close(); this.connection = undefined; }

    private state(profile: string) {
        return this.database()?.prepare('SELECT * FROM interviews WHERE dataset=? AND profile=?')
            .get(dataset, profile) as State | undefined;
    }

    private rows(profile: string) {
        return (this.database()?.prepare('SELECT id, original, body FROM evidence WHERE dataset=? AND profile=?')
            .all(dataset, profile) ?? []) as Row[];
    }

    read(profile: string): InterviewSnapshot {
        const state = this.state(profile);
        const {customPrompt, enabled, fallback} = state ? JSON.parse(state.preferences) : {...defaults, enabled: false};
        return { profileId: profile, revision: state?.revision ?? 0,
            originalPrompt: state && liveInterviewPrompt(), customPrompt, options: {enabled, fallback},
            records: this.rows(profile).flatMap(row => row.body ? [JSON.parse(row.body)] : []) };
    }

    active(profile: string) {
        const state = this.state(profile);
        if (!state || !JSON.parse(state.preferences).enabled) return;
        const snapshot = this.read(profile);
        return { ...snapshot, instruction: snapshot.originalPrompt };
    }

    preview(profile: string, directory: string): InterviewPreview {
        const data = readHandoff(directory);
        const token = randomUUID();
        this.staged = { profile, revision: this.state(profile)?.revision ?? 0, token, data };
        const saved = new Map(this.rows(profile).map(row => [row.id, row]));
        const facts = data.records.filter(item => item.kind === 'profile');
        const preview: InterviewPreview = {token, added: 0, pending: 0, unchanged: 0, conflicts: [], facts};
        for (const item of data.records) {
            const row = saved.get(item.id);
            if (!row) {
                preview.added++;
                if (item.status === 'pending') preview.pending++;
            } else if (row.original !== digest(JSON.stringify(item)) || row.body !== JSON.stringify(item)) {
                preview.conflicts.push(item.id);
            } else preview.unchanged++;
        }
        return preview;
    }

    // SQLite serialization includes committed pages. Reopen the exact snapshot and check it before mutation.
    backup(target: string) {
        const db = this.database();
        if (!db) throw new Error('No interview database to back up.');
        const bytes = db.serialize();
        const restored = new Database(bytes);
        try {
            if (restored.pragma('integrity_check', {simple: true}) !== 'ok' ||
                restored.pragma('user_version', {simple: true}) !== 1) throw new Error('Interview backup verification failed.');
        } finally { restored.close(); }
        writeFileSync(target, bytes, {flag: 'wx', mode: 0o600});
    }

    change(profile: string, revision: number, action: InterviewAction) {
        const stale = () => { throw new Error('Interview data changed. Reload and preview again.'); };
        const staged = this.staged;
        if (action.type === 'import') {
            if (!staged || staged.token !== action.token || staged.profile !== profile || staged.revision !== revision) stale();
            if (this.database()) this.backup(this.file + '.' + randomUUID() + '.bak');
        }
        const initialize = action.type === 'import' || action.type === 'create';
        const db = this.database(initialize);
        if (!db) throw new Error('Import the interview folder first.');
        db.transaction(() => {
            const state = this.state(profile);
            if ((state?.revision ?? 0) !== revision || (!state && !initialize) || (state && action.type === 'create')) stale();
            const insert = db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING');
            const add = (item: InterviewRecord) => {
                const body = JSON.stringify(item);
                insert.run(dataset, profile, item.id, digest(body), body);
            };
            if (action.type === 'import' || action.type === 'create') {
                db.prepare('INSERT OR IGNORE INTO interviews(dataset,profile,instruction,preferences) VALUES(?,?,?,?)')
                    .run(dataset, profile, liveInterviewPrompt(), JSON.stringify(defaults));
                if (action.type === 'import') staged.data.records.forEach(add);
            } else if (action.type === 'options' || action.type === 'prompt') {
                // Only an explicit prompt edit may change this field. Imports and toggles cannot set it.
                const saved = JSON.parse(state.preferences);
                const {enabled, fallback} = action.type === 'options' ? action.options : saved;
                const prompt = action.type === 'prompt' ? field(action.text, MAX_FIELD) : saved.customPrompt;
                const customPrompt = prompt === liveInterviewPrompt() ? undefined : prompt;
                if (![enabled, fallback].every(v => typeof v === 'boolean')) throw new Error('Invalid interview options.');
                db.prepare('UPDATE interviews SET preferences=? WHERE dataset=? AND profile=?')
                    .run(JSON.stringify({enabled, fallback, customPrompt}), dataset, profile);
            } else if (action.type === 'add') {
                const kind = action.kind ?? 'profile';
                if (!['profile', 'answer_example', 'scenario'].includes(kind)) throw new Error('Unknown record type.');
                const question = kind === 'profile' && !action.question ? undefined : field(action.question, 1000);
                add({id: randomUUID(), kind, question, text: field(action.text), topic: question ? 'My questions' : 'Correction',
                    source: 'user', source_questions: [], status: 'pending', localOnly: false});
            } else {
                const row = this.rows(profile).find(row => row.id === action.id);
                if (!row?.body) throw new Error('Record unavailable.');
                const item: InterviewRecord = JSON.parse(row.body);
                switch (action.type) {
                    case 'approve': item.status = 'approved'; break;
                    case 'reject': item.status = 'rejected'; break;
                    case 'edit':
                        item.text = field(action.text);
                        if (action.question !== undefined) item.question = field(action.question, 1000);
                        item.status = 'pending';
                        break;
                    case 'privacy': item.localOnly = !item.localOnly; break;
                    case 'delete': break;
                    default: throw new Error('Unknown interview action.');
                }
                // A null body retains only the key and digest, so reimport cannot resurrect a deletion.
                db.prepare('UPDATE evidence SET body=? WHERE dataset=? AND profile=? AND id=?')
                    .run(action.type === 'delete' ? null : JSON.stringify(item), dataset, profile, item.id);
            }
            db.prepare('UPDATE interviews SET revision=revision+1 WHERE dataset=? AND profile=?').run(dataset, profile);
        }).immediate();
        this.staged = undefined;
        return this.read(profile);
    }
}
