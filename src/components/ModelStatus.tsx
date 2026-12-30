import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2, Mic, Sparkles, X } from 'lucide-react';
import { STANDARD_CLOUD_MODELS, prettifyModelId } from '../utils/modelUtils';

type Config = Awaited<ReturnType<typeof window.electronAPI.getCurrentLlmConfig>>;
type Speech = { name: string; state: 'selected' | 'checking' | 'ready' | 'error'; message?: string };

const providers = {
    google: 'Google Speech', deepgram: 'Deepgram Nova-3', soniox: 'Soniox STT-RT v4',
    elevenlabs: 'ElevenLabs Scribe v2', openai: 'OpenAI Transcribe',
    azure: 'Azure Speech', ibmwatson: 'IBM Watson', groq: 'Groq Whisper',
};

function modelName(id: string) {
    for (const provider of Object.values(STANDARD_CLOUD_MODELS)) {
        const index = provider.ids.indexOf(id);
        if (index >= 0) return provider.names[index];
    }
    return prettifyModelId(id);
}

export default function ModelStatus() {
    const [config, setConfig] = useState<Config>();
    const [speech, setSpeech] = useState<Speech>();
    const [visible, setVisible] = useState(() => !sessionStorage.getItem('model-status-dismissed'));
    const dismiss = () => {
        sessionStorage.setItem('model-status-dismissed', '1');
        setVisible(false);
    };
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const api = window.electronAPI;
        let version = 0;
        const refresh = async () => {
            const request = ++version;
            try {
                const next = await api.getCurrentLlmConfig();
                if (request !== version) return;
                setConfig(next);
            } catch {
                if (request === version) setConfig(undefined);
            }
        };
        if (!visible) return;
        void refresh();
        const modelChanged = api.onModelChanged(refresh);
        const fastChanged = api.onGroqFastTextChanged(refresh);
        return () => {
            version++;
            modelChanged();
            fastChanged();
        };
    }, [visible]);

    useEffect(() => {
        const api = window.electronAPI;
        let disposed = false;
        let timer: number;
        const retry = () => setAttempt(value => value + 1);
        const check = async () => {
            let name = 'Transcription';
            try {
                const credentials = await api.getStoredCredentials();
                if (disposed) return;
                const provider = credentials.sttProvider;
                name = providers[provider];
                if (provider === 'groq') {
                    name = credentials.groqSttModel === 'whisper-large-v3' ? 'Groq Whisper v3' : 'Groq Whisper v3 Turbo';
                }
                if (provider === 'groq' && !credentials.hasSttGroqKey) {
                    setSpeech({ name, state: 'error', message: 'Add a Whisper key in Audio settings' });
                    return;
                }
                if (provider !== 'groq') {
                    setSpeech({ name, state: 'selected' });
                    return;
                }
                setSpeech({ name, state: 'checking' });
                const result = await api.testSttConnection('groq', '');
                if (disposed) return;
                if (result.success) {
                    setSpeech({ name, state: 'ready' });
                    return;
                }
            } catch {
                if (disposed) return;
            }
            setSpeech({ name, state: 'error', message: 'Couldn’t verify transcription' });
            if (attempt === 0) timer = window.setTimeout(retry, 10000);
        };
        timer = window.setTimeout(check, 150);
        window.addEventListener('online', retry);
        return () => {
            disposed = true;
            window.clearTimeout(timer);
            window.removeEventListener('online', retry);
        };
    }, [attempt]);

    useEffect(() => {
        if (!visible || !speech || speech.state === 'checking' || speech.state === 'error') return;
        const timer = window.setTimeout(dismiss, 5500);
        return () => window.clearTimeout(timer);
    }, [visible, speech, config]);

    if (!visible || (!config && !speech)) return null;
    const fast = config?.fastModel && config.fastModel !== config.model ? config.fastModel : undefined;
    const label = config && (config.customName || (config.isOllama ? `Ollama · ${config.model}` : modelName(config.model)));
    return (
        <div role="status" className="no-drag fixed bottom-5 right-5 z-[2000] w-80 rounded-2xl border border-white/10 bg-zinc-900/95 px-4 py-3 text-xs text-slate-100 shadow-xl">
            <div className="mb-1 flex items-center justify-between font-medium">
                Active models
                <button aria-label="Dismiss model status" className="rounded p-1 hover:bg-white/10" onClick={dismiss}><X size={14} /></button>
            </div>
            {speech && (
                <div className="flex items-center gap-2 py-1">
                    {speech.state === 'checking' && <Loader2 size={14} className="animate-spin" />}
                    {speech.state === 'ready' && <CheckCircle2 size={14} className="text-emerald-400" />}
                    {speech.state === 'error' && <CircleAlert size={14} className="text-amber-400" />}
                    {speech.state === 'selected' && <Mic size={14} />}
                    <span className="text-slate-400">Captions</span>
                    <span className="ml-auto">{speech.name}</span>
                    {speech.state === 'ready' && <span className="text-emerald-300">Ready</span>}
                </div>
            )}
            {speech?.message && (
                <div className="flex justify-between gap-2 py-1 text-amber-300">
                    {speech.message}
                    <button className="text-blue-300" onClick={() => setAttempt(value => value + 1)}>Retry</button>
                </div>
            )}
            {config && (
                <div className="flex items-center gap-2 py-1">
                    <Sparkles size={14} />
                    <span className="text-slate-400">{fast ? 'Default' : 'Replies'}</span>
                    <span className="ml-auto break-all">{label}</span>
                    {!config.configured && <span className="text-amber-300">Key needed</span>}
                </div>
            )}
            {fast && <div className="flex justify-between gap-2 py-1 pl-[22px]"><span className="text-slate-400">Fast replies</span>{modelName(fast)}</div>}
        </div>
    );
}
