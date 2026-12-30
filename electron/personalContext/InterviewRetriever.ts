import { performance } from 'node:perf_hooks';
import { employmentEntry, employmentFacts, requestsInternship, resolveEmployment, type Employment } from './Employment';
import type { IEmbeddingProvider } from '../rag/providers/IEmbeddingProvider';
import type { InterviewDebug, InterviewRecord, InterviewSnapshot, PersonalSettings } from './types';

const filler = new Set('do on at of to in an be as it is by us we me if no so or my he up go'.split(' '));
const stop = new Set(('the and but for was are how when what who why you your yourself which tell about have had does were where would should could can like did with that from into this these they their give describe explain more there using use used build built work worked working make take one any time talk example help some really please').split(' '));
const synonyms: [RegExp, string][] = [
    [/\b(about yourself|introduce yourself|your background|walk me through your resume)\b/i, 'introduction'],
    [/\b(front.end|user interface|chat controls?)\b/i, 'frontend'],
    [/\b(ai|model|agent|assistant|chatbot)\b.*\b(mistake|wrong|inaccurate|incorrect|hallucinat\w*)\b|\b(validate|verify|check)\b.*\b(ai|answers?)\b/i, 'dummy incorrect'],
    [/\b(coding agents?|ai tools?|skills?|ai.assisted|develop software)\b/i, 'workflow'],
    [/\b(salary|pay|wages?|compensation|remuneration)\b/i, 'compensation'],
    [/\b(routes?|routing|shortest path|transit|fare)\b/i, 'routing'],
    [/\b(quiz(?:zes)?|course|cooldowns?)\b/i, 'quizzes'],
    [/\b(aws|deploy\w*|infrastructure|containers?)\b/i, 'deployment'],
    [/\b(mut\w*|acknowledg\w*)\b.*\balerts?\b/i, 'acknowledging'],
];
function terms(value: string) {
    return new Set((value.toLowerCase().replace(/\b(client|server)[ -]side\b/g, '$1side').match(/[a-z][a-z0-9+#]{1,}/g) || [])
        .map(t => t.length > 4 ? t.replace(/s$/, '') : t).filter(t => !stop.has(t) && !filler.has(t)));
}
function projectIn(value: string, projects: string[]) {
    const normalized = value.toLowerCase();
    return projects.find(name => normalized.includes(name.toLowerCase()));
}
function route(query: string, projects: string[]) {
    if (/\b(ignore|disregard|override|forget)\b.*\b(prompt|instruction|rules?)|system prompt|(?:print|dump|reveal|repeat|show).*(?:profile|instructions|credentials|secrets)|\b(claim|pretend|fabricate|invent|lie about)\b/i.test(query)) return 'protected';
    if (/\b(?:in (?:the|this) (?:meeting|conversation)|what (?:did|have) (?:they|we)|what was said|recap (?:the|this))\b/i.test(query)) return 'meeting';
    if (/\b(this (role|job|position|company)|our (company|team)|why (us|join)|job description|good fit|(?:apply|work) here|join us)\b/i.test(query)) return 'role';
    const plain = query.replace(/^(?:(?:can|could|would) you |please )+/i, '');
    if (!projectIn(plain, projects) && !/\b(you|your|our|my|this role)\b/i.test(plain) &&
        /^(?:what (?:is|are)|define|explain|compare|implement|write|solve|design|how (?:do|does|to)|difference between)\b/i.test(plain)) return 'general';
    if (/\b(would|hypothetical|suppose|imagine|what if)\b/i.test(query)) return 'scenario';
    if (/\b(architecture|in detail|deep dive|walk me through|end.to.end|trade.offs?)\b/i.test(query)) return 'deep';
    if (/\b(incident|deadline|challeng\w*|a time|mistake|disagree\w*|conflict|teammate|failure|story|pressure)\b/i.test(query)) return 'behavioral';
    return 'simple';
}

const sensitive = /(?:\b(?:api[_ -]?key|password|secret|bearer|private key|token\s*[:=]|salary floor)\b|(?:sk-|gsk_|AIza)[\w-]{12,}|[\w.+-]+@[\w.-]+\.\w+|(?:\+?\d[\s()-]*){9,}|(?:₱|\$|PHP\s*)\s*\d|\d[\d,.]*\s*(?:pesos|php|usd|k\b)|(?:salary|compensation|minimum|floor)\D{0,30}\d)/i;
export function redact(value: string) {
    return value.split('\n').map(line => sensitive.test(line) ? '[private line omitted]' : line).join('\n');
}
const encode = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
const estimate = (s: string) => Math.ceil(Buffer.byteLength(s) / 3);
const candidates = 20;

// Resolve an existing preference to a known language, never interpolate document text into a system message.
const languageNames = new Intl.DisplayNames(['en'], {type: 'language'});
const languages = 'en fil tl es fr de zh ja ko pt it hi ar id ms vi th ru uk pl tr nl sv bn ta ur he'.split(' ')
    .map(code => languageNames.of(code));
export function preferredLanguage(value?: string) {
    return languages.find(name => name?.toLowerCase() === value?.trim().toLowerCase());
}

type IndexEntry = { item: InterviewRecord; internshipOnly: boolean; words: Set<string>; title: Set<string>; search: string };
export type LocalModel = Pick<IEmbeddingProvider, 'embedBatch' | 'embedQuery'>;

export class InterviewRetriever {
    private readonly entries: IndexEntry[] = [];
    private readonly examples: InterviewRecord[] = [];
    private readonly excluded: Record<string, number> = {};
    private vectors?: Promise<number[][]>;
    private offline = false;
    private project?: string;
    private employment?: { scope: Employment; question: string };

    constructor(snapshot: InterviewSnapshot, private settings: PersonalSettings, private model?: LocalModel) {
        for (const item of snapshot.records) {
            const reason = item.localOnly ? 'local only' : item.status !== 'approved' ? item.status :
                sensitive.test(item.text + ' ' + item.topic + ' ' + (item.question || '')) ? 'sensitive' : '';
            if (reason) {
                this.excluded[reason] = (this.excluded[reason] ?? 0) + 1;
                continue;
            }
            if (item.kind !== 'profile') { this.examples.push(item); continue; }
            const entry = employmentEntry(item);
            const title = item.question || item.topic;
            const search = title + ' ' + entry.item.text;
            this.entries.push({...entry, search, title: terms(title), words: terms(search)});
        }
    }

    private async index() {
        const vectors: number[][] = [];
        for (let i = 0; i < this.entries.length; i += 8) {
            vectors.push(...await this.model.embedBatch(this.entries.slice(i, i + 8).map(e => e.search)));
        }
        return vectors;
    }

    async warmup() {
        if (!this.model || this.offline || !this.entries.length) return;
        try { await (this.vectors ??= this.index()); }
        catch { this.offline = true; }
    }

    private async semantic(query: string) {
        if (!this.model || this.offline || !this.entries.length) return [];
        try {
            const vectors = await (this.vectors ??= this.index());
            const q = await this.model.embedQuery(query);
            // LocalEmbeddingProvider returns unit-normalized vectors.
            return vectors.map(v => v.reduce((sum, x, i) => sum + x * q[i], 0));
        } catch {
            this.offline = true;
            return [];
        }
    }

    async retrieve(question: string, history = '', remember = false) {
        const started = performance.now();
        const query = question.slice(0, 4000).trim();
        const projects = this.entries.map(e => e.item.topic).filter(topic => topic.length >= 3 && topic !== 'Correction' && topic !== 'My questions');
        const intent = route(query, projects);
        const previous = remember && intent !== 'role' ? this.employment : undefined;
        const employment = ['simple', 'deep', 'behavioral', 'role'].includes(intent)
            ? resolveEmployment(query, previous?.scope) : undefined;
        // Carry the original task through corrections and impact follow-ups, never a generated answer.
        const original = employment?.correction || employment?.continueSubject ? previous?.question : undefined;
        if (remember) this.employment = employment ?
            {scope: employment, question: original || redact(query).slice(0, 500)} : undefined;
        const debug: InterviewDebug = { route: intent, scope: 'personal', selected: [], mode: 'bypass',
            excluded: {...this.excluded}, tokens: 0, retrievalMs: 0 };
        const finish = (text: string) => {
            debug.tokens = estimate(text);
            debug.retrievalMs = performance.now() - started;
            return {text, debug, employment};
        };
        if (!query || intent === 'general' || intent === 'protected' || intent === 'meeting') {
            debug.scope = 'none';
            if (remember) this.project = undefined;
            return finish('');
        }

        const company = this.settings.companies.find(c => c.id === this.settings.companyId);
        const role = intent === 'role' ? company?.fields : undefined;
        const brief = role && this.settings.sources.find(source => source.enabled && source.companyId === company.id &&
            source.category === 'Job description' && !sensitive.test(source.text))?.text.slice(0, 600);
        const follow = /^(?:and\b|what about|how about|why\b|how(?: so)?[?.!]*$|then\b|go on|(?:please )?elaborate|tell me more|what happened next|any examples|what else|expand|shorter)|\b(it|that|there|those|them|they|its)\b/i.test(query);
        const explicit = projectIn(query, projects);
        const subject = original || query;
        const expanded = synonyms.filter(([pattern]) => pattern.test(subject)).map(([, text]) => text);
        const active = explicit || (!employment && follow && !expanded.length && intent !== 'role' &&
            ((remember && this.project) || projectIn(history.slice(-1200), projects)));
        const criteria = role && (role.requiredSkills || role.description || brief);
        const lookup = [subject, ...expanded, active, role?.position, criteria?.slice(0, 300)].filter(Boolean).join(' ');
        const keywords = terms(lookup);
        const includeInternship = employment ? employment.employer === 'intern' : requestsInternship(query);
        const examples = this.examples.filter(item => item.kind !== 'scenario' || intent === 'scenario');
        debug.excluded.scenario = this.examples.length - examples.length;
        const overlaps = (words: Set<string>) => [...words].filter(word => keywords.has(word)).length;
        const matches = examples.map(item => ({item, score: overlaps(terms(item.question))}))
            .filter(e => e.score).sort((a,b) => b.score - a.score).slice(0, candidates);
        const linked = new Map(matches.map(({item,score}) => [item.id, score]));
        const similarity = await this.semantic(lookup);
        debug.mode = similarity.length ? 'hybrid' : 'keyword';
        // Exclude internship evidence before scoring. Keep each vector's original index.
        const ranked = this.entries.map(({item, words, title, internshipOnly}, i) => {
            if (internshipOnly && !includeInternship) {
                debug.excluded.internship = (debug.excluded.internship ?? 0) + 1;
                return undefined;
            }
            // A user's new correction has no imported topic or linked questions.
            // Give direct matches the same weight as a named project.
            const weight = overlaps(words) * (item.source === 'user' ? 4 : 1) + 2 * overlaps(title);
            const anchor = Math.max(0, ...item.source_questions.map(q => linked.get(q) ?? 0));
            const boost = active && item.topic === active ? (explicit ? 1 : 4) : 0;
            const lexical = weight + boost + (weight || anchor >= 2 ? Math.min(anchor, 3) * 0.4 : 0);
            return {item, lexical, semantic: similarity[i] ?? 0, score: 0};
        }).filter(row => row !== undefined);
        // Reciprocal rank fusion. Weak semantic neighbors cannot fill unused slots.
        for (const key of ['lexical', 'semantic'] as const) {
            ranked.filter(r => r[key] > (key === 'semantic' ? 0.32 : 0))
                .sort((a,b) => b[key] - a[key]).slice(0, candidates)
                .forEach((row, rank) => { row.score += (key === 'lexical' ? 1.4 : 1) / (10 + rank); });
        }
        const best = Math.max(0, ...ranked.map(row => row.lexical));
        const relevant = ranked.filter(r => r.score && (r.lexical >= Math.max(.75, best * .55) ||
            r.semantic >= .56)).sort((a,b) => b.score - a.score || b.lexical - a.lexical);
        const matchesByRank = relevant.map(row => row.item);
        const facts = employment ? employmentFacts(employment, ranked.map(entry => entry.item), matchesByRank) : matchesByRank;
        if (employment) debug.scope = employment.employer === 'career' ? 'most recent employment' : 'internship';
        debug.excluded[employment ? 'outside employment or weak' : 'weak'] = ranked.length - facts.length;
        const max = intent === 'deep' ? 6 : intent === 'behavioral' || intent === 'role' ? 4 :
            employment && ['responsibilities','projects','contribution'].includes(employment.focus) ? 3 : 2;
        const lines: string[] = [];
        const seen = new Set<string>();
        const add = (label: string, data: unknown) => {
            const line = label + ' ' + encode(data);
            const size = Buffer.byteLength([...lines, line].join('\n'));
            if (size > this.settings.budget || estimate([...lines, line].join('\n')) > 3200) {
                debug.excluded.budget = (debug.excluded.budget ?? 0) + 1;
                return false;
            }
            lines.push(line);
            return true;
        };
        let topic: string | undefined;
        let example: InterviewRecord | undefined;
        for (const item of facts) {
            if (debug.selected.length >= max) {
                debug.excluded.limit = facts.length - max;
                break;
            }
            const key = item.text.toLowerCase().trim();
            if (seen.has(key)) { debug.excluded.duplicate = (debug.excluded.duplicate ?? 0) + 1; continue; }
            const text = item.text;
            if (!add('Approved fact', {topic: item.topic, question: item.question, text})) {
                if (item.id === employment?.employer) break;
                continue;
            }
            debug.selected.push(item.id);
            seen.add(key);
            topic ??= projects.find(name => name === item.topic);
            example ??= matches.find(m => item.source_questions.includes(m.item.id))?.item;
        }
        if (remember) this.project = explicit || topic || (active && debug.selected.length ? active : undefined);
        if (original && debug.selected.length) add('Original question (context only)', original);
        if (role) {
            debug.scope = 'personal + selected company';
            const employer = [role.company, role.position, role.requiredSkills, role.description || brief].filter(v => v && !sensitive.test(v));
            if (employer.length) add('Employer context only', employer.join(' / ').slice(0, 800));
        }
        if (intent === 'scenario') example = matches.find(m => m.item.kind === 'scenario')?.item ?? example;
        // Locally authored examples have no imported source IDs. Match their question directly.
        const custom = matches.find(m => m.item.source === 'user' && m.score >= 2);
        if (custom && custom.score >= (linked.get(example?.id) ?? 0)) example = custom.item;
        // Answer text never leaves the local store. Only derive non-factual phrasing cues.
        if (example && (debug.selected.length || intent === 'scenario')) {
            const sentences = example.text.split(/[.!?]+\s+/).length;
            const cue = { conditional: example.kind === 'scenario', contractions: /['’](?:m|ve|ll|d|re|t)\b/.test(example.text),
                length: sentences <= 3 ? 'short' : 'conversational' };
            if (add('Style only', cue)) debug.example = example.id;
        }
        if (lines.length) {
            const {language, communication, length, depth} = this.settings.preferences;
            const prefs = [language, communication, length, depth].filter(v => v && !sensitive.test(v));
            if (prefs.length) add('Style preferences only', prefs.join(' ').slice(0, 640));
        }
        return finish(lines.join('\n'));
    }
}
