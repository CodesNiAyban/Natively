/**
 * RestSTT - REST-based Speech-to-Text for Groq, OpenAI Whisper, ElevenLabs, Azure, and IBM Watson
 *
 * Implements the same EventEmitter interface as GoogleSTT:
 *   Events: 'transcript' ({ text, isFinal, confidence }), 'error' (Error)
 *   Methods: start(), stop(), write(chunk: Buffer)
 *
 * Buffers raw PCM chunks, prepends a WAV header, and uploads via REST every ~3 seconds.
 * Supports two upload modes:
 *   - Multipart FormData (Groq, OpenAI, ElevenLabs)
 *   - Raw binary body (Azure, IBM Watson)
 */

import { EventEmitter } from 'events';
import axios from 'axios';
import FormData from 'form-data';
import { GroqAudioBudget } from './GroqAudioBudget';
import { RECOGNITION_LANGUAGES } from '../config/languages';

export type RestSttProvider = 'groq' | 'openai' | 'elevenlabs' | 'azure' | 'ibmwatson';

interface RestSttProviderConfig {
    endpoint: string;
    model: string;
    authHeader: Record<string, string>;
    uploadType: 'multipart' | 'binary';
    extraFormFields?: Record<string, string>;
    /** Extract transcript text from the API response */
    extractTranscript: (data: any) => string;
}

type ProviderConfigFactory = (apiKey: string, region?: string, languageKey?: string) => RestSttProviderConfig;

const PROVIDER_CONFIGS: Record<RestSttProvider, ProviderConfigFactory> = {
    groq: (apiKey, region, languageKey) => {
        const lang = languageKey ? RECOGNITION_LANGUAGES[languageKey]?.iso639 : undefined;
        return {
            endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
            model: 'whisper-large-v3-turbo',
            authHeader: { Authorization: `Bearer ${apiKey}` },
            uploadType: 'multipart',
            extraFormFields: {
                temperature: '0',
                response_format: 'json',
                ...(lang ? { language: lang } : {})
            },
            extractTranscript: (data: any) => {
                if (typeof data === 'string') return data;
                return data?.text ?? '';
            },
        };
    },
    openai: (apiKey, region, languageKey) => {
        const lang = languageKey ? RECOGNITION_LANGUAGES[languageKey]?.iso639 : undefined;
        return {
            endpoint: 'https://api.openai.com/v1/audio/transcriptions',
            model: 'whisper-1',
            authHeader: { Authorization: `Bearer ${apiKey}` },
            uploadType: 'multipart',
            extraFormFields: {
                ...(lang ? { language: lang } : {})
            },
            extractTranscript: (data: any) => {
                if (typeof data === 'string') return data;
                return data?.text ?? '';
            },
        };
    },
    elevenlabs: (apiKey, region, languageKey) => {
        const lang = languageKey ? RECOGNITION_LANGUAGES[languageKey]?.iso639 : undefined;
        return {
            endpoint: 'https://api.elevenlabs.io/v1/speech-to-text',
            model: 'scribe_v2',
            authHeader: { 'xi-api-key': apiKey },
            uploadType: 'multipart',
            extraFormFields: {
                ...(lang ? { language_code: lang } : {})
            },
            extractTranscript: (data: any) => {
                if (typeof data === 'string') return data;
                return data?.text ?? '';
            },
        };
    },
    azure: (apiKey, region = 'eastus', languageKey) => {
        const lang = languageKey ? RECOGNITION_LANGUAGES[languageKey]?.bcp47 : undefined;
        const finalLang = lang || 'en-US';
        return {
            endpoint: `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${finalLang}`,
            model: '',
            authHeader: { 'Ocp-Apim-Subscription-Key': apiKey },
            uploadType: 'binary',
            extractTranscript: (data: any) => {
                return data?.DisplayText ?? '';
            },
        };
    },
    ibmwatson: (apiKey, region = 'us-south', languageKey) => {
        const lang = languageKey ? RECOGNITION_LANGUAGES[languageKey]?.bcp47 : undefined;
        const finalLang = lang || 'en-US';
        return {
            endpoint: `https://api.${region}.speech-to-text.watson.cloud.ibm.com/v1/recognize?language=${finalLang}`,
            model: '',
            authHeader: { Authorization: `Basic ${Buffer.from(`apikey:${apiKey}`).toString('base64')}` },
            uploadType: 'binary',
            extractTranscript: (data: any) => {
                try {
                    return data?.results?.[0]?.alternatives?.[0]?.transcript ?? '';
                } catch {
                    return '';
                }
            },
        };
    },
};

// Minimum buffer size before sending (avoid sending tiny fragments)
// 16kHz * 2 bytes/sample * 1 channel * 0.125 seconds = 4000 bytes
// Lowered from 16000 to allow short command utterances ("Yes", "Stop") to flush instantly.
const MIN_BUFFER_BYTES = 4000;

// Safety-net upload interval (ms). Primary flush is triggered by speech_ended events.
// This fires as a backstop if someone talks continuously for >10s without any pause,
// preventing unbounded buffer growth and Whisper API timeouts.
const SAFETY_NET_INTERVAL_MS = 10000;

// Silence threshold - if RMS is below this, skip the upload
const SILENCE_RMS_THRESHOLD = 50;

export class RestSTT extends EventEmitter {
    private provider: RestSttProvider;
    private apiKey: string;
    private region?: string;
    private config: RestSttProviderConfig;

    private chunks: Buffer[] = [];
    private totalBufferedBytes = 0;
    private safetyNetTimer: NodeJS.Timeout | null = null;
    private isActive = false;
    private isUploading = false;
    private flushPending = false;  // Bug #2 fix: queue flush when upload in progress

    // Audio config (must match SystemAudioCapture output)
    private sampleRate = 16000;
    private numChannels = 1;
    private bitsPerSample = 16;

    private pauseTimer?: NodeJS.Timeout;
    private partialTurn = '';
    private finishPending = false;
    private sessionVersion = 0;
    private budgetTimer?: NodeJS.Timeout;
    private retries = 0;

    constructor(provider: RestSttProvider, apiKey: string, modelOverride?: string, region?: string,
        private readonly livePreview = false, private readonly budget = new GroqAudioBudget()) {
        super();
        this.provider = provider;
        this.apiKey = apiKey;
        this.region = region;
        this.config = PROVIDER_CONFIGS[provider](apiKey, region);
        if (modelOverride) {
            this.config.model = modelOverride;
        }
        console.log(`[RestSTT] Initialized for provider: ${provider}, model: ${this.config.model || '(default)'}`);
    }

    /**
     * Update API key (e.g., when user saves a new key)
     */
    public setApiKey(apiKey: string): void {
        this.apiKey = apiKey;
        this.config = PROVIDER_CONFIGS[this.provider](apiKey, this.region);
        console.log(`[RestSTT] API key updated for ${this.provider}`);
    }

    /**
     * Update sample rate to match the audio source
     */
    public setSampleRate(rate: number): void {
        if (this.sampleRate === rate) return;
        console.log(`[RestSTT] Updating sample rate to ${rate}Hz`);
        this.sampleRate = rate;
    }

    /**
     * Update channel count
     */
    public setAudioChannelCount(count: number): void {
        if (this.numChannels === count) return;
        console.log(`[RestSTT] Updating channel count to ${count}`);
        this.numChannels = count;
    }

    /**
     * Update recognition language
     */
    public setRecognitionLanguage(key: string): void {
        console.log(`[RestSTT] Updating recognition language to: ${key}`);
        const model = this.config.model;
        this.config = PROVIDER_CONFIGS[this.provider](this.apiKey, this.region, key);
        if (this.provider === 'groq') this.config.model = model;
    }

    /**
     * No-op for RestSTT (no Google credentials needed)
     */
    public setCredentials(_keyFilePath: string): void {
        console.log(`[RestSTT] setCredentials called (no-op for REST provider)`);
    }

    /**
     * Start the upload timer
     */
    public start(): void {
        if (this.isActive) return;

        console.log(`[RestSTT] Starting (${this.provider})...`);
        this.isActive = true;
        this.sessionVersion++;
        this.partialTurn = '';
        this.retries = 0;
        this.finishPending = false;
        this.flushPending = false;
        this.chunks = [];
        this.totalBufferedBytes = 0;

        // Safety-net timer: flush even during continuous speech to prevent
        // unbounded buffer growth and Whisper API file-size/timeout errors.
        // Primary flush is driven by Rust speech_ended events.
        this.safetyNetTimer = setInterval(() => {
            this.flushAndUpload();
        }, SAFETY_NET_INTERVAL_MS);
    }

    /**
     * Discard pending audio and prevent uploads from crossing meeting boundaries.
     */
    public stop(): void {
        if (!this.isActive) return;

        console.log(`[RestSTT] Stopping (${this.provider})...`);
        this.isActive = false;
        clearTimeout(this.pauseTimer);
        clearTimeout(this.budgetTimer);
        this.budgetTimer = undefined;

        if (this.safetyNetTimer) {
            clearInterval(this.safetyNetTimer);
            this.safetyNetTimer = null;
        }

        this.sessionVersion++;
        this.chunks = [];
        this.totalBufferedBytes = 0;
        this.flushPending = false;
    }

    /**
     * Write raw PCM audio data to the internal buffer
     */
    public write(audioData: Buffer): void {
        if (!this.isActive) return;
        if (this.provider === 'groq' && !this.isSilent(audioData)) {
            clearTimeout(this.pauseTimer);
            this.finishPending = false;
            this.pauseTimer = setTimeout(() => void this.flushAndUpload(true), this.livePreview ? 850 : 1500);
        }
        this.chunks.push(audioData);
        this.totalBufferedBytes += audioData.length;
        // Bound memory during an extended provider cooldown.
        if (this.budgetTimer && this.totalBufferedBytes > this.sampleRate * this.numChannels * 2 * 90) {
            this.chunks = [];
            this.totalBufferedBytes = 0;
            this.partialTurn = '';
            this.emit('error', new Error('Groq is still rate limited. The audio buffer filled up.'));
            return;
        }
        // Upload each sample once. Keep continuous speech provisional until a real pause.
        if (this.livePreview && this.totalBufferedBytes >= this.sampleRate * this.numChannels * 2 * 5) {
            void this.flushAndUpload(false);
        }
    }

    private publishTurn(text: string, final: boolean): void {
        this.partialTurn = [this.partialTurn, text.trim()].filter(Boolean).join(' ');
        if (this.partialTurn) {
            this.emit('transcript', { text: this.partialTurn, isFinal: final, confidence: final ? 1 : 0.8 });
        }
        if (final) this.partialTurn = '';
    }

    /**
     * Called when the native SilenceSuppressor detects speech has ended.
     * Allow brief pauses inside a question before finalizing the interviewer turn.
     */
    public notifySpeechEnded(): void {
        if (!this.isActive) return;
        if (this.provider === 'groq') {
            clearTimeout(this.pauseTimer);
            this.pauseTimer = setTimeout(() => void this.flushAndUpload(true), this.livePreview ? 650 : 1300);
            return;
        }

        console.log(`[RestSTT] Speech ended detected by native VAD — flushing buffer immediately`);
        this.flushAndUpload();
    }

    /**
     * Concatenate buffered chunks, add WAV header, and upload to REST API
     */
    private async flushAndUpload(final = true): Promise<void> {
        if (!this.isActive) return;
        if (this.budgetTimer) {
            this.finishPending ||= final;
            return;
        }
        if (this.isUploading) {
            this.flushPending = true;
            this.finishPending ||= final;
            return;
        }
        if (this.totalBufferedBytes < MIN_BUFFER_BYTES) {
            if (final) this.publishTurn('', true);
            return;
        }

        // Reset safety-net timer to prevent double-flush
        if (this.safetyNetTimer) {
            clearInterval(this.safetyNetTimer);
            this.safetyNetTimer = setInterval(() => {
                this.flushAndUpload();
            }, SAFETY_NET_INTERVAL_MS);
        }

        // Grab current buffer and reset
        const currentChunks = this.chunks;
        const session = this.sessionVersion;
        this.chunks = [];
        this.totalBufferedBytes = 0;

        // Concatenate all chunks
        const rawPcm = Buffer.concat(currentChunks);

        // Check for silence (skip upload if audio is too quiet)
        if (this.isSilent(rawPcm)) {
            if (final) this.publishTurn('', true);
            if (Math.random() < 0.1) {
                console.log(`[RestSTT] Skipping silent buffer (${rawPcm.length} bytes)`);
            }
            return;
        }

        if (this.provider === 'groq') {
            const wait = this.budget.reserve();
            if (wait > 0) {
                this.emit('caption-delay', 'Groq request limit. Buffering interviewer audio.');
                this.deferAudio(rawPcm, final, wait);
                return;
            }
        }

        // Add WAV header
        const wavBuffer = this.addWavHeader(rawPcm, this.sampleRate);

        this.isUploading = true;

        try {
            const transcript = await this.uploadAudio(wavBuffer);
            if (session !== this.sessionVersion) return;
            this.retries = 0;
            this.publishTurn(transcript || '', final);
        } catch (error) {
            if (session === this.sessionVersion && this.isActive) {
                const status = axios.isAxiosError(error) ? error.response?.status : undefined;
                const timeout = axios.isAxiosError(error) && (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || status === 408);
                const reason = status === 429 ? 'Groq rate limit' : timeout ? 'Transcription timeout' :
                    status === 401 || status === 403 ? 'Check your transcription key in Audio settings' :
                    status ? `Transcription service error (${status})` : 'Transcription connection interrupted';
                console.warn('[RestSTT]', this.provider, reason);
                if (this.provider === 'groq' && axios.isAxiosError(error) &&
                    (status === 429 || !status || timeout || status >= 500)) {
                    const seconds = Number(error.response?.headers?.['retry-after']) || 2 ** this.retries;
                    const wait = Math.max(1000, seconds * 1000);
                    if (status === 429) this.budget.pause(wait);
                    if (this.retries < 2 && wait <= 60000) {
                        this.retries++;
                        this.emit('caption-delay', `${reason}. Retrying with buffered audio.`);
                        this.deferAudio(rawPcm, final && !this.totalBufferedBytes, wait);
                        return;
                    }
                }
                this.retries = 0;
                this.partialTurn = '';
                this.emit('error', new Error(reason));
            }
        } finally {
            this.isUploading = false;

            // Bug #2 fix: if a flush was requested while we were uploading, process it now
            if (this.flushPending) {
                this.flushPending = false;
                const finish = this.finishPending;
                this.finishPending = false;
                void this.flushAndUpload(finish);
            }
        }
    }

    private deferAudio(pcm: Buffer, final: boolean, wait: number) {
        this.chunks.unshift(pcm);
        this.totalBufferedBytes += pcm.length;
        this.finishPending ||= final;
        this.flushPending = false;
        this.budgetTimer = setTimeout(() => {
            this.budgetTimer = undefined;
            const finish = this.finishPending;
            this.finishPending = false;
            void this.flushAndUpload(finish);
        }, Math.min(wait, 60000));
    }

    /**
     * Upload WAV audio to the REST endpoint
     */
    private async uploadAudio(wavBuffer: Buffer): Promise<string> {
        if (this.config.uploadType === 'binary') {
            return this.uploadBinary(wavBuffer);
        }
        return this.uploadMultipart(wavBuffer);
    }

    /**
     * Upload via multipart FormData (Groq, OpenAI, ElevenLabs)
     */
    private async uploadMultipart(wavBuffer: Buffer): Promise<string> {
        const form = new FormData();

        form.append('file', wavBuffer, {
            filename: 'audio.wav',
            contentType: 'audio/wav',
        });

        // ElevenLabs uses 'model_id' instead of 'model'
        if (this.provider === 'elevenlabs') {
            form.append('model_id', this.config.model);
        } else {
            form.append('model', this.config.model);
        }

        if (this.config.extraFormFields) {
            for (const [key, value] of Object.entries(this.config.extraFormFields)) {
                form.append(key, value);
            }
        }

        const response = await axios.post(this.config.endpoint, form, {
            headers: {
                ...this.config.authHeader,
                ...form.getHeaders(),
            },
            timeout: 30000,
        });

        return this.config.extractTranscript(response.data);
    }

    /**
     * Upload via raw binary body (Azure, IBM Watson)
     */
    private async uploadBinary(wavBuffer: Buffer): Promise<string> {
        const response = await axios.post(this.config.endpoint, wavBuffer, {
            headers: {
                ...this.config.authHeader,
                'Content-Type': 'audio/wav',
            },
            timeout: 30000,
        });

        return this.config.extractTranscript(response.data);
    }

    /**
     * Check if audio buffer is essentially silence
     */
    private isSilent(pcmBuffer: Buffer): boolean {
        let sum = 0;
        const step = 20; // Sample every 20th sample for speed
        let count = 0;

        for (let i = 0; i < pcmBuffer.length - 1; i += 2 * step) {
            const sample = pcmBuffer.readInt16LE(i);
            sum += sample * sample;
            count++;
        }

        if (count === 0) return true;
        const rms = Math.sqrt(sum / count);
        return rms < SILENCE_RMS_THRESHOLD;
    }

    /**
     * Add a WAV RIFF header to raw PCM data
     * Critical: Most REST STT APIs require a valid WAV file, NOT raw PCM
     */
    private addWavHeader(samples: Buffer, sampleRate: number = 16000): Buffer {
        const buffer = Buffer.alloc(44 + samples.length);
        // RIFF chunk descriptor
        buffer.write('RIFF', 0);
        buffer.writeUInt32LE(36 + samples.length, 4);
        buffer.write('WAVE', 8);
        // fmt sub-chunk
        buffer.write('fmt ', 12);
        buffer.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
        buffer.writeUInt16LE(1, 20);  // AudioFormat (1 = PCM)
        buffer.writeUInt16LE(this.numChannels, 22);  // NumChannels
        buffer.writeUInt32LE(sampleRate, 24); // SampleRate
        buffer.writeUInt32LE(sampleRate * this.numChannels * (this.bitsPerSample / 8), 28); // ByteRate
        buffer.writeUInt16LE(this.numChannels * (this.bitsPerSample / 8), 32); // BlockAlign
        buffer.writeUInt16LE(this.bitsPerSample, 34); // BitsPerSample
        // data sub-chunk
        buffer.write('data', 36);
        buffer.writeUInt32LE(samples.length, 40);
        // Copy raw PCM data
        samples.copy(buffer, 44);

        return buffer;
    }
}
