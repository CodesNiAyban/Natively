import { useEffect, useId, useState } from 'react';
import { Database, FileDown, FileText, FileUp, FolderOpen, MessageSquareText, Plus, RotateCcw, Search, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { InterviewLibrary, RetrievalDetails } from './InterviewLibrary';
import { button, Disclosure, input, muted, primary, quiet, Switch } from './PersonalControls';
import { usePersonalStatus } from '../../hooks/usePersonalStatus';
import { preferencePresets } from '../../../electron/personalContext/defaults';
import {
    categories, companyFields, personalFields, preferenceFields, DEFAULT_BUDGET, MIN_BUDGET, MAX_BUDGET,
    MAX_FIELD, MAX_RECORDS, MAX_SOURCE, type InterviewAction, type InterviewPreview, type InterviewSnapshot,
    type KnowledgeSource, type PersonalBlock, type PersonalSettings, type PersonalSnapshot, type Profile,
} from '../../../electron/personalContext/types';

const tabs = ['System Prompt', 'RAG Context'] as const;
const {custom: _custom, ...styleFields} = preferenceFields;

function Selection({ label, value, options, onChange, empty = 'None' }: {
    label: string; value: string | null; options: { id: string; name: string }[];
    onChange: (value: string | null) => void; empty?: string;
}) {
    return <label className="block space-y-1.5 text-sm">
        <span>{label}</span>
        <select className={input} value={value ?? ''} onChange={e => onChange(e.target.value || null)}>
            <option value="">{empty}</option>
            {options.map(option => <option value={option.id} key={option.id}>{option.name}</option>)}
        </select>
    </label>;
}

function Fields<K extends string>({ labels, values, onChange }: {
    labels: Partial<Record<K, string>>; values: Partial<Record<K, string>>;
    onChange: (values: Partial<Record<K, string>>) => void;
}) {
    return <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))]">
        {(Object.keys(labels) as K[]).map(key => <label className="block space-y-1 text-sm" key={key}>
            <span>{labels[key]}</span>
            <textarea className={input + ' resize-y'} rows={3} maxLength={MAX_FIELD} value={values[key] ?? ''}
                onChange={event => onChange({ ...values, [key]: event.target.value })} />
        </label>)}
    </div>;
}

function ProfileEditor<K extends string>({ profiles, labels, active, onChange, onRemove, kind }: {
    profiles: Profile<Partial<Record<K, string>>>[]; labels: Record<K, string>; active: string | null;
    onChange: (profiles: Profile<Partial<Record<K, string>>>[], active: string | null) => void;
    onRemove: (id: string) => void; kind: 'personal' | 'company';
}) {
    const [editing, setEditing] = useState(active);
    const profile = profiles.find(candidate => candidate.id === editing);
    const add = (name: string, fields: Partial<Record<K, string>> = {}) => {
        const id = crypto.randomUUID();
        onChange([...profiles, { id, name, fields }], active ?? id);
        setEditing(id);
    };
    const update = (entry: Profile<Partial<Record<K, string>>>) =>
        onChange(profiles.map(candidate => candidate.id === entry.id ? entry : candidate), active);

    return <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={profiles.length >= MAX_RECORDS}
                onClick={() => add(kind === 'company' ? 'New company profile' : 'New personal profile')}><Plus size={14} /> New profile</button>
        </div>
        <Selection label="Profile to edit" value={profile?.id ?? null} options={profiles} onChange={setEditing} empty="Choose a profile" />
        {profile && <>
            <label className="block space-y-1 text-sm">
                <span>Profile label</span>
                <input className={input} value={profile.name} maxLength={160} onChange={e => update({ ...profile, name: e.target.value })} />
            </label>
            <Fields labels={labels} values={profile.fields} onChange={fields => update({ ...profile, fields })} />
            <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={profile.id === active}
                    onClick={() => onChange(profiles, profile.id)}>{profile.id === active ? 'Selected profile' : 'Select this profile'}</button>
                <button type="button" className={button} onClick={() => { onRemove(profile.id); setEditing(null); }}>
                    <Trash2 size={14} /> Delete profile
                </button>
            </div>
            {kind === 'company' && <p className={muted}>Deleting a company also removes its assigned knowledge sources when you save.</p>}
        </>}
    </div>;
}

export function PersonalIntelligenceSettings({ openProTools }: { openProTools?: () => void }) {
    const api = window.electronAPI?.personalIntelligence;
    const status = usePersonalStatus();
    const [snapshot, setSnapshot] = useState<PersonalSnapshot>();
    const [draft, setDraft] = useState<PersonalSettings>();

    const [tab, setTab] = useState<number>(0);
    const baseId = useId();
    const [library, setLibrary] = useState<InterviewSnapshot>();
    const [incoming, setIncoming] = useState<InterviewPreview>();
    const [promptText, setPromptText] = useState<string>();
    const [entryDirty, setEntryDirty] = useState(false);
    const [libraryError, setLibraryError] = useState('');
    const [sourceId, setSourceId] = useState<string | null>(null);
    const [question, setQuestion] = useState('');
    const [useSession, setUseSession] = useState(false);
    const [preview, setPreview] = useState<PersonalBlock | null>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const dirty = draft !== snapshot?.settings;

    const load = (next: PersonalSnapshot) => {
        setSnapshot(next);
        setDraft(next.settings);
        setPreview(undefined);
    };

    useEffect(() => {
        if (!api) return;
        let mounted = true;
        void api.read().then(next => { if (mounted) load(next); }).catch(() => {
            if (mounted) setError('Could not load Personal Intelligence settings.');
        });
        return () => { mounted = false; };
    }, [api]);

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await action();
        } catch (failure) {
            const message = failure instanceof Error ? failure.message : 'The request failed.';
            setError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
        } finally {
            setBusy(false);
        }
    };


    const savedProfile = snapshot?.settings.personalId;
    useEffect(() => {
        setLibrary(undefined);
        setIncoming(undefined);
        setPromptText(undefined);
        setLibraryError('');
        if (!api || !savedProfile) return;
        let current = true;
        void api.interviewRead().then(data => {
            if (current && data.profileId === savedProfile) setLibrary(data);
        }).catch(() => { if (current) setLibraryError('Could not load interview data. Reopen these settings to retry.'); });
        return () => { current = false; };
    }, [api, savedProfile]);

    if (!api || !draft || !snapshot) {
        return <div className="space-y-2"><h3 className="text-lg font-semibold">Personal Intelligence</h3>
            <p className={muted}>{error || (api ? 'Loading settings…' : 'Available in the Natively desktop app.')}</p></div>;
    }

    const change = (values: Partial<PersonalSettings>) => {
        if (values.personalId !== undefined && values.personalId !== draft.personalId && (entryDirty || promptDirty) &&
            !window.confirm('Discard unsaved prompt or entry edits and switch profiles?')) return;
        setDraft({ ...draft, ...values });
    };
    const source = draft.sources.find(entry => entry.id === sourceId);
    const updateSource = (values: Partial<KnowledgeSource>) => change({
        sources: draft.sources.map(entry => entry.id === sourceId ? { ...entry, ...values } : entry),
    });
    const addSource = (entry: KnowledgeSource) => {
        change({ sources: [...draft.sources, entry] });
        setSourceId(entry.id);
    };
    const importFile = () => run(async () => {
        const result = await api.importFile();
        if (!result) return;
        if (result.kind === 'backup') {
            if ((entryDirty || promptDirty || dirty) && !window.confirm('Replace unsaved edits with this backup?')) return;
            setDraft({ ...result.settings, enabled: false });
            setNotice('Backup loaded into the editor. Review the data and enable personalization when ready. Saving replaces the current data.');
            return;
        }
        if (result.kind === 'profile') {
            if (draft.profiles.length >= MAX_RECORDS) throw new Error('Delete a personal profile before importing another.');
            change({ profiles: [...draft.profiles, result.profile], personalId: draft.personalId ?? result.profile.id });
            setNotice('Profile imported. Save changes to keep it.');
            return;
        }
        const previous = draft.sources.find(entry => entry.id === result.source.id || entry.digest === result.source.digest);
        if (previous) {
            setSourceId(previous.id);
            setNotice('This document is already in your knowledge sources.');
            return;
        }
        if (draft.sources.length >= MAX_RECORDS) throw new Error('Delete a knowledge source before importing another.');
        addSource(result.source);
        setNotice('Review the extracted text and save changes to keep it.');
    });


    const selected = draft.profiles.find(profile => profile.id === draft.personalId);
    const profileChanged = draft.personalId !== savedProfile;
    const data = !profileChanged && library?.profileId === savedProfile ? library : undefined;
    const installed = !!data?.revision;
    const savedPrompt = data?.customPrompt ?? data?.originalPrompt ?? '';
    const promptDirty = promptText !== undefined && promptText !== savedPrompt;
    const changeLibrary = (action: InterviewAction, done?: (next: InterviewSnapshot) => void) => void run(async () => {
        if (!data) return;
        const next = await api.interviewChange(data.profileId, data.revision, action);
        setLibrary(next);
        setIncoming(undefined);
        setPreview(undefined);
        if (action.type === 'prompt') setPromptText(undefined);
        done?.(next);
    });
    const save = () => run(async () => {
        if (dirty) load(await api.save(draft, snapshot.revision));
        setNotice('Settings saved.');
    });
    const options = data?.options;
    const loading = !!savedProfile && !profileChanged && !data && !libraryError;
    const option = (key: 'enabled' | 'fallback', label: string) =>
        options && installed && <Switch label={label} checked={options[key]}
            change={value => changeLibrary({type:'options', options:{...options,[key]:value}})}/>;
    const switchTab = (index: number) => {
        setTab(index);
        setNotice('');
        setError('');
    };
    const stageImport = () => run(async () => setIncoming(await api.interviewPreview()));

    return <fieldset disabled={busy} className="min-w-0 space-y-4 text-text-primary">
        <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-semibold tracking-tight">Personal Intelligence</h3>
            <Switch compact label="Enable Personal Intelligence" checked={draft.enabled} change={enabled => {
                if (dirty || snapshot.recovered) change({enabled});
                else void run(async () => load(await api.save({...draft,enabled}, snapshot.revision)));
            }}/>
        </div>
        <div role="tablist" aria-label="Personal Intelligence" className="flex rounded-xl bg-bg-sidebar p-1">
            {tabs.map((name,index) => {
                const Icon = index ? Database : MessageSquareText;
                return <button role="tab" id={baseId+'-tab-'+index} aria-controls={baseId+'-panel-'+index} aria-selected={tab === index}
                    tabIndex={tab === index ? 0 : -1} key={name} onClick={() => switchTab(index)} onKeyDown={e => {
                        if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
                        e.preventDefault();
                        const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1-index;
                        switchTab(next);
                        document.getElementById(baseId+'-tab-'+next)?.focus();
                    }}
                    className={'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-[13px] font-medium transition-colors ' +
                        (tab === index ? 'bg-bg-item-active text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary')}>
                    <Icon size={15} className={tab === index ? 'text-accent-primary' : ''}/>{name}
                </button>;
            })}
        </div>
        {snapshot.recovered && <p role="alert" className="text-xs text-amber-500">Stored data could not be read. Saving replaces the unreadable file.</p>}
        {libraryError && <p role="alert" className="text-xs text-red-500">{libraryError}</p>}
        {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
        {notice && <p role="status" className={muted}>{notice}</p>}
        <section role="tabpanel" id={baseId+'-panel-0'} aria-labelledby={baseId+'-tab-0'} hidden={tab !== 0}>
            {loading ? <p className={muted}>Loading prompt…</p> : profileChanged ?
                <p className={muted}>Save the profile selection to load its prompt.</p> : installed && data ?
                <div className="space-y-3 pb-4">
                    <div className="flex items-center justify-between gap-2">
                        <label htmlFor={baseId+'-prompt'} className="text-sm font-semibold">Live interview instructions</label>
                        <button className={quiet} disabled={(promptText ?? savedPrompt) === data.originalPrompt}
                            onClick={() => setPromptText(data.originalPrompt)}><RotateCcw size={13}/> Restore original</button>
                    </div>
                    <textarea id={baseId+'-prompt'} className={input + ' block h-[clamp(180px,32vh,350px)] resize-y leading-relaxed custom-scrollbar'}
                        maxLength={MAX_FIELD} value={promptText ?? savedPrompt} onChange={e => setPromptText(e.target.value)}/>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={muted + ' min-w-0 flex-1 truncate'} title={selected?.name}>{selected?.name}</span>
                        {promptDirty && <button className={quiet} onClick={() => setPromptText(undefined)}>Discard</button>}
                        <button className={primary} disabled={!promptDirty || !promptText?.trim()}
                            onClick={() => changeLibrary({type:'prompt',text:promptText!}, () => setNotice('Prompt saved.'))}>Save prompt</button>
                    </div>
                    <p className={muted}>{options?.enabled ? 'Gemini or Groq uses these instructions for live suggestions and follow-ups.' :
                        'The interview library is off. Enable it in RAG Context to use this prompt.'}</p>
                </div> : <div className="space-y-2 pb-4">
                    <label className="block space-y-2 text-sm font-semibold"><span>Answer instructions</span>
                        <textarea className={input + ' block resize-y font-normal'} rows={7} maxLength={MAX_FIELD}
                            placeholder="Describe how you want answers to sound." value={draft.preferences.custom ?? ''}
                            onChange={e => change({preferences:{...draft.preferences,custom:e.target.value}})}/>
                    </label>
                    <p className={muted}>These preferences guide standard answers. Create a library in RAG Context to customize your interview prompt.</p>
                </div>}
            <Disclosure label="Answer preferences" icon={SlidersHorizontal} info={draft.preferences.language}>
                <div className="flex flex-wrap gap-2">
                    {Object.entries(preferencePresets).map(([label, preferences]) => <button key={label} className={button}
                        onClick={() => change({preferences:{...preferences}})}>Use {label.toLowerCase()} preset</button>)}
                </div>
                <Fields labels={installed ? preferenceFields : styleFields} values={draft.preferences} onChange={preferences => change({preferences})} />
            </Disclosure>
        </section>
        <section role="tabpanel" id={baseId+'-panel-1'} aria-labelledby={baseId+'-tab-1'} hidden={tab !== 1}>
            <div className="pb-4">
                {profileChanged ? <p className={muted}>Save your profile selection to load its entries.</p> :
                    loading ? <p className={muted}>Loading entries…</p> :
                    installed && data ? <InterviewLibrary key={data.profileId} data={data} change={changeLibrary} onDirty={setEntryDirty}/> :
                    !libraryError && <div className="rounded-xl border border-border-muted bg-bg-card p-4">
                        <h4 className="text-sm font-semibold">Questions & answers</h4>
                        <p className={muted + ' mt-1'}>{selected ?
                            'Create a blank library or import questions, examples and facts for ' + selected.name + '.' :
                            'Choose or create a personal profile below to start your interview library.'}</p>
                        {data && <button className={primary + ' mt-3 mr-2'} onClick={() => changeLibrary({type: 'create'})}>Create empty library</button>}
                        {data && <button className={primary + ' mt-3'} onClick={() => void stageImport()}><FolderOpen size={14}/> Import folder</button>}
                    </div>}
            </div>
            {incoming && data && <div className="mb-4 space-y-2 rounded-xl border border-border-muted p-3 text-sm">
                <p>{incoming.added} new · {incoming.pending} pending · {incoming.unchanged} unchanged</p>
                {!!incoming.conflicts.length && <p className="break-words text-amber-500">Keeping local changes or deletions for {incoming.conflicts.join(', ')}</p>}
                <details><summary className="cursor-pointer">Review incoming facts ({incoming.facts.length})</summary>
                    <div className="max-h-60 overflow-auto">{incoming.facts.map(fact =>
                        <p className="my-2 break-words" key={fact.id}><strong>{fact.id} · {fact.status}</strong> {fact.text}</p>)}</div>
                </details>
                <p className={muted}>First import enables the library. Approved facts can be shared with Gemini or Groq. Examples guide style.</p>
                <div className="flex flex-wrap gap-2">
                    <button className={primary} onClick={() => changeLibrary({type:'import',token:incoming.token})}>Import into {selected?.name}</button>
                    <button className={button} onClick={() => setIncoming(undefined)}>Cancel</button>
                </div>
            </div>}
            <Disclosure label="Test retrieval" icon={Search}>
                <p className={muted}>Check which saved details match a question locally.</p>
                    <input className={input} placeholder="Enter a sample question" aria-label="Preview question"
                        value={question} maxLength={4000} onChange={event => { setQuestion(event.target.value); setPreview(undefined); }} />
                    {status?.sessionOpen && <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={useSession} onChange={event => { setUseSession(event.target.checked); setPreview(undefined); }} />
                        Use recent session transcript for relevance
                    </label>}
                    <button type="button" className={button} disabled={dirty || !question.trim()}
                        onClick={() => void run(async () => setPreview(await api.preview(question, useSession) ?? null))}>Preview saved context</button>
                    {preview && <><p className={muted}>{new TextEncoder().encode(preview.text).length} / {draft.budget} bytes</p>
                        {preview.debug && <RetrievalDetails debug={preview.debug} />}
                        {preview.text && <details><summary className="cursor-pointer text-sm">Show personal text</summary>
                            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg-sidebar p-3 text-xs">{preview.text}</pre>
                        </details>}</>}
                    {preview === null && <p className={muted}>No personal context matched the saved configuration and question.</p>}

                {data && installed && <>
                    <button className={quiet} onClick={() => void run(async () => setLibrary(await api.interviewRead()))}>Refresh last request</button>
                    {data.debug && <RetrievalDetails debug={data.debug}/>}
                </>}
            </Disclosure>
            <Disclosure label="Profiles" icon={Users} info={selected?.name ?? 'No active profile'}>
                <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))]">
                    <Selection label="Personal profile" value={draft.personalId} options={draft.profiles} onChange={personalId => change({personalId})}/>
                    <Selection label="Company" value={draft.companyId} options={draft.companies} onChange={companyId => change({companyId})}/>
                </div>
                {installed && <p className={muted}>Interview answers use approved facts from the library. Profile fields apply when the library is off.</p>}
                <details>
                    <summary className="mb-3 cursor-pointer font-medium">Manage personal profiles</summary>
            <ProfileEditor key="personal" kind="personal" labels={personalFields}
                profiles={draft.profiles} active={draft.personalId}
                onChange={(profiles, personalId) => change({ profiles, personalId })}
                onRemove={id => change({ profiles: draft.profiles.filter(entry => entry.id !== id), personalId: draft.personalId === id ? null : draft.personalId })} />

                </details>
                <details>
                    <summary className="mb-3 cursor-pointer font-medium">Manage companies</summary>
            <ProfileEditor key="company" kind="company" labels={companyFields}
                profiles={draft.companies} active={draft.companyId}
                onChange={(companies, companyId) => change({ companies, companyId })}
                onRemove={id => change({
                    companies: draft.companies.filter(entry => entry.id !== id), companyId: draft.companyId === id ? null : draft.companyId,
                    sources: draft.sources.filter(entry => entry.companyId !== id),
                })} />


                </details>
                {openProTools && <button className={button} onClick={openProTools}>Pro profile tools</button>}
            </Disclosure>
            <Disclosure label="Documents" icon={FileText} info={String(draft.sources.length)}>
                {installed && <p className={muted}>Only the selected company’s job description is used from these documents in interview mode.</p>}
                <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} onClick={() => void importFile()}><FileUp size={14} /> Import document</button>
                    <button type="button" className={button} disabled={draft.sources.length >= MAX_RECORDS} onClick={() => addSource({
                        id: crypto.randomUUID(), name: 'New knowledge source', text: '', category: 'Technical knowledge',
                        enabled: true, companyId: null,
                    })}><Plus size={14} /> Add text</button>
                </div>
                <Selection label="Source to edit" value={sourceId} options={draft.sources} onChange={setSourceId} empty="Choose a source" />
                {source && <>
                    <label className="block space-y-1 text-sm"><span>Source name</span>
                        <input className={input} maxLength={160} value={source.name} onChange={e => updateSource({ name: e.target.value })} />
                    </label>
                    <label className="block space-y-1 text-sm"><span>Category</span>
                        <select className={input} value={source.category} onChange={e => {
                            const category = categories.find(value => value === e.target.value);
                            if (category) updateSource({ category });
                        }}>
                            {categories.map(category => <option key={category}>{category}</option>)}
                        </select>
                    </label>
                    <Selection label="Available to" value={source.companyId} options={draft.companies}
                        onChange={companyId => updateSource({ companyId })} empty="All company profiles" />
                    <p className={muted}>Assign job descriptions and company research to their company profile.</p>
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={source.enabled} onChange={e => updateSource({ enabled: e.target.checked })} /> Include in retrieval
                    </label>
                    <label className="block space-y-1 text-sm"><span>Source text</span>
                        <textarea className={input + ' resize-y'} rows={12} maxLength={MAX_SOURCE} value={source.text}
                            onChange={e => updateSource({ text: e.target.value })} />
                    </label>
                    <button type="button" className={button} onClick={() => {
                        change({ sources: draft.sources.filter(entry => entry.id !== source.id) });
                        setSourceId(null);
                    }}><Trash2 size={14} /> Delete stored source</button>
                </>}
            </Disclosure>
            <Disclosure label="Library settings" icon={SlidersHorizontal} info={installed ? options?.enabled ? 'Enabled' : 'Disabled' : undefined}>
                {option('enabled','Use interview library')}
                {option('fallback','Allow Gemini and Groq to back each other up')}
                <p className={muted}>Groq uses Qwen for screenshots. With backup enabled, Gemini and Groq can retry a failed request with the same screenshots and approved context.</p>
                <label className="block space-y-1">
                    <span>Maximum personal context (UTF-8 bytes)</span>
                    <input className={input} type="number" min={MIN_BUDGET} max={MAX_BUDGET} value={Number.isNaN(draft.budget) ? '' : draft.budget}
                        onChange={event => change({budget:event.target.valueAsNumber})}/>
                </label>
                {installed && <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void stageImport()}><FolderOpen size={14}/> Import folder</button>
                    <button className={button} onClick={() => void run(async () => {
                        if (await api.interviewExport()) setNotice('Exported all entries, including private text.');
                    })}><FileDown size={14}/> Export entries</button>
                </div>}
                <p className={muted}>Settings backups contain profiles, documents and preferences. Interview entries are stored separately.</p>
                <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void importFile()}>Import settings</button>
                    <button className={button} disabled={dirty}
                        onClick={() => void run(async () => { if (await api.exportFile()) setNotice('Settings backup exported.'); })}>Export settings</button>
                    <button className={quiet} onClick={() => {
                        change({personalId:null, companyId:null, budget:DEFAULT_BUDGET, preferences:{...preferencePresets['Live interview']}});
                        setNotice('Defaults restored in the editor. Save to apply. Profiles and sources are kept.');
                    }}>Reset settings</button>
                </div>
            </Disclosure>
        </section>
        {dirty && <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-border-muted bg-bg-main py-3">
            <span className={muted + ' mr-auto'}>Unsaved settings</span>
            <button className={quiet} onClick={() => load(snapshot)}>Discard</button>
            <button className={primary} onClick={() => void save()}>Save changes</button>
        </div>}
    </fieldset>;
}
