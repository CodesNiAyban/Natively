import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, CircleHelp, FileText, Lock, Plus, Search, Trash2 } from 'lucide-react';
import type {
    InterviewAction, InterviewDebug, InterviewRecord, InterviewSnapshot,
} from '../../../electron/personalContext/types';
import { button, input, muted, primary, quiet } from './PersonalControls';

export function RetrievalDetails({ debug }: { debug: InterviewDebug }) {
    return <div className={muted}>
        <p>{debug.route} · {debug.scope} · {debug.mode} · {debug.tokens} estimated tokens</p>
        <p>Facts {debug.selected.join(', ') || '—'} · Style {debug.example ?? '—'}</p>
        <p>Excluded {Object.entries(debug.excluded).map(([reason, count]) => count + ' ' + reason).join(', ') || '—'}</p>
        <p>Retrieval {debug.retrievalMs.toFixed(1)} ms · First token {debug.firstTokenMs == null ? 'unmeasured' : debug.firstTokenMs.toFixed(1) + ' ms'}</p>
    </div>;
}
type Format = 'personal' | 'example' | 'scenario' | 'fact';
const byNumber = new Intl.Collator('en', {numeric: true});
const formats = { personal: 'Personal Q&A', example: 'Style example', scenario: 'Hypothetical Q&A', fact: 'Fact' };
const kinds = { personal: 'profile', example: 'answer_example', scenario: 'scenario', fact: 'profile' } as const;

function formatOf(record: InterviewRecord): Format {
    if (record.kind === 'profile') return record.question ? 'personal' : 'fact';
    return record.kind === 'scenario' ? 'scenario' : 'example';
}

type Change = (action: InterviewAction, done?: (data: InterviewSnapshot) => void) => void;
function RecordEditor({item, change, close, onCreated, onDirty}: {
    item?: InterviewRecord; change: Change; close: () => void; onCreated: (next: InterviewSnapshot) => void;
    onDirty: (dirty: boolean) => void;
}) {
    const [format, setFormat] = useState<Format>(item ? formatOf(item) : 'personal');
    const [question, setQuestion] = useState(item?.question ?? '');
    const [answer, setAnswer] = useState(item?.text ?? '');
    const isFact = format === 'fact';
    const dirty = !item || answer !== item.text || question !== (item.question ?? '');
    const valid = !!answer.trim() && (isFact || !!question.trim());
    const unsaved = dirty && !!(item || answer || question);
    useEffect(() => {
        onDirty(unsaved);
        return () => onDirty(false);
    }, [onDirty, unsaved]);
    const save = () => {
        const fields = { text: answer.trim(), question: isFact ? undefined : question.trim() };
        if (item) {
            change({type: 'edit', id: item.id, ...fields}, () => {
                setAnswer(fields.text);
                setQuestion(fields.question ?? '');
            });
        } else {
            change({type: 'add', kind: kinds[format], ...fields}, onCreated);
        }
    };
    const back = () => {
        if (!unsaved || window.confirm('Discard unsaved changes to this entry?')) close();
    };
    return <div className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <button className={quiet} onClick={back}><ArrowLeft size={14}/> All entries</button>
            {item ? <span className={muted}>{formats[format]} · {item.status}{item.localOnly && ' · Local only'}</span>
                : <select aria-label="Entry format" className="rounded-lg border border-border-muted bg-bg-sidebar px-2 py-1.5"
                    value={format} onChange={e => setFormat(e.target.value as Format)}>
                    {Object.entries(formats).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                </select>}
        </div>
        {!isFact && <label className="block space-y-1.5 font-medium">
            <span>Question</span>
            <textarea className={input + ' block resize-y font-normal'} maxLength={1000} rows={2}
                placeholder="What would the interviewer ask?" value={question} onChange={e => setQuestion(e.target.value)} />
        </label>}
        <label className="block space-y-1.5 font-medium">
            <span>{isFact ? 'Fact' : 'Answer'}</span>
            <textarea className={input + ' block resize-y font-normal'} maxLength={4000} rows={6}
                placeholder={isFact ? 'Write one specific detail about your experience.' : 'Write your answer in your own words.'}
                value={answer} onChange={e => setAnswer(e.target.value)} />
        </label>
        <p className={muted}>{format === 'scenario' ? 'Used only for hypothetical questions.' :
            format === 'example' ? 'Guides phrasing only. Personal claims need a separate approved fact.' :
                'Only approved text can support personal claims. Edits require approval.'}</p>
        <div className="flex flex-wrap items-center gap-2">
            {dirty ? <button className={primary} disabled={!valid} onClick={save}>Save for review</button> :
                item && item.status !== 'approved' && <button className={primary} onClick={() => change({type:'approve',id:item.id})}>
                    <Check size={14}/> Approve</button>}
            {item && <>
                {item.status !== 'rejected' && <button className={button} disabled={dirty}
                    onClick={() => change({type:'reject',id:item.id})}>Reject</button>}
                <button className={button} disabled={dirty} onClick={() => change({type:'privacy',id:item.id})}>
                    <Lock size={13}/>{item.localOnly ? 'Allow retrieval' : 'Make local only'}</button>
                <button className={quiet + ' ml-auto hover:text-red-500'} onClick={() => {
                    if (window.confirm('Permanently delete this entry?')) change({type:'delete',id:item.id}, close);
                }}><Trash2 size={14}/> Delete</button>
            </>}
        </div>
        {item && <details className={muted}><summary className="cursor-pointer">Source details</summary>
            <p className="break-words pt-1">{item.source === 'user' ? 'Added manually' : item.source} · {item.id} · {item.topic}</p>
            {isFact && item.source_questions.length > 0 && <p>Linked questions {item.source_questions.join(', ')}</p>}
        </details>}
    </div>;
}

export function InterviewLibrary({data, change, onDirty}: {
    data: InterviewSnapshot; change: Change; onDirty: (dirty: boolean) => void;
}) {
    const [editing, setEditing] = useState<string>();
    const lastRow = useRef<string>();
    const list = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    const item = data.records.find(r => r.id === editing);
    useEffect(() => {
        if (editing) lastRow.current = editing;
        else list.current?.querySelector<HTMLButtonElement>('[data-record="' + lastRow.current + '"]')?.focus();
    }, [editing]);
    if (editing === '+' || item) return <RecordEditor key={editing} item={item} change={change} onDirty={onDirty}
        onCreated={next => {
            const existing = new Set(data.records.map(r => r.id));
            setEditing(next.records.find(r => !existing.has(r.id))?.id);
        }} close={() => setEditing(undefined)} />;
    const questions = data.records.filter(r => r.question);
    const pending = data.records.filter(r => r.status === 'pending').length;
    const terms = query.trim().toLowerCase().split(/\s+/);
    const rows = data.records.filter(r => {
        if (filter === 'qa' && !r.question || filter === 'facts' && r.question ||
            filter === 'private' && !r.localOnly || filter === 'scenario' && r.kind !== 'scenario' ||
            filter.startsWith('topic:') && r.topic !== filter.slice(6) ||
            ['approved','pending','rejected'].includes(filter) && filter !== r.status) return false;
        const haystack = [r.id, r.topic, r.question, r.text].join(' ').toLowerCase();
        return terms.every(word => haystack.includes(word));
    }).sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') ||
        Number(b.source === 'user') - Number(a.source === 'user') ||
        Number(!!b.question) - Number(!!a.question) || byNumber.compare(a.id, b.id));
    return <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
                <h4 className="text-sm font-semibold">Questions & answers</h4>
                <p className={muted}>{questions.length} questions · {data.records.length - questions.length} facts{pending > 0 && ' · ' + pending + ' pending'}</p>
            </div>
            <button className={primary} onClick={() => setEditing('+')}><Plus size={14}/> Add entry</button>
        </div>
        <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"/>
                <input type="search" aria-label="Search questions, answers and facts" placeholder="Search questions, answers and facts"
                    className={input + ' pl-9'} value={query} onChange={e => setQuery(e.target.value)}/>
            </label>
            <select className="max-w-[35%] rounded-lg border border-border-muted bg-bg-sidebar px-2 text-xs"
                aria-label="Filter entries" value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="all">All entries</option>
                <option value="qa">Q&A</option><option value="facts">Facts</option>
                <option value="scenario">Hypothetical</option>
                <option value="pending">Pending ({pending})</option><option value="approved">Approved</option>
                <option value="rejected">Rejected</option><option value="private">Local only</option>
                <optgroup label="Question groups">{[...new Set(questions.map(r => r.topic))].map(topic =>
                    <option key={topic} value={'topic:' + topic}>{topic}</option>)}</optgroup>
            </select>
        </div>
        <div ref={list} key={filter + query} className="max-h-[clamp(180px,32vh,340px)] divide-y divide-border-muted overflow-y-auto rounded-xl border border-border-muted bg-bg-card custom-scrollbar">
            {rows.map(record => <button key={record.id} data-record={record.id} onClick={() => setEditing(record.id)}
                className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-bg-item-active focus-visible:outline-offset-[-2px]">
                {record.question ? <CircleHelp className="shrink-0 text-accent-primary" size={16}/> :
                    <FileText className="shrink-0 text-text-secondary" size={16}/>}
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium" title={record.question || record.topic}>
                        {record.question || (record.source === 'user' && !record.localOnly ? record.text.slice(0,100) : record.topic)}
                    </span>
                    <span className="block truncate text-xs text-text-secondary">
                        {record.source !== 'user' && record.id + ' · '}{record.question ? record.topic : 'Fact'}
                        {record.kind === 'scenario' && ' · Hypothetical'}
                        {record.status !== 'approved' && ' · ' + record.status}
                    </span>
                </span>
                {record.localOnly && <Lock aria-label="Local only" size={13} className="text-text-secondary"/>}
                <ChevronRight className="shrink-0 text-text-secondary" size={15}/>
            </button>)}
            {!rows.length && <p className={muted + ' p-5 text-center'}>No matching entries. Try another search or filter.</p>}
        </div>
    </div>;
}
