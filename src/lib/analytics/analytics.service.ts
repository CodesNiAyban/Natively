// Community builds do not report usage.

export type ModelProviderType = 'cloud' | 'local';

export type AssistantMode = 'launcher' | 'overlay' | 'undetectable' | string;

export type AnalyticsEventName =
    // App Lifecycle
    | 'app_opened'
    | 'app_closed'
    | 'first_launch'
    // Feature Usage
    | 'assistant_started'
    | 'assistant_stopped'
    | 'mode_selected'
    | 'copy_answer_clicked'
    | 'calendar_connected'
    | 'pdf_exported'
    // Meeting Lifecycle
    | 'meeting_started'
    | 'meeting_ended'
    // Model Usage
    | 'model_used'
    // Session
    | 'session_duration'
    // Engagement
    | 'command_executed'
    | 'conversation_started';

interface ModelUsedPayload {
    model_name: string;
    provider_type: ModelProviderType;
    latency_ms: number;
    tokens_used?: number;
}

interface SessionDurationPayload {
    duration_seconds: number;
    assistant_active_seconds?: number;
    idle_seconds?: number;
}

// --- Provider Detection ---

/** Detect if a model is running locally (Ollama) or in the cloud */
export function detectProviderType(modelName: string): ModelProviderType {
    const lower = modelName.toLowerCase();
    // Ollama / local model patterns
    if (
        lower.startsWith('ollama:') ||
        lower.includes('llama') ||
        lower.includes('mistral') ||
        lower.includes('codellama') ||
        lower.includes('phi') ||
        lower.includes('deepseek') ||
        lower.includes('qwen') ||
        lower.includes('vicuna') ||
        lower.includes('orca')
    ) {
        return 'local';
    }
    // Cloud models (Gemini, GPT, Claude, Groq)
    return 'cloud';
}

// --- Service ---

class AnalyticsService {
    private static instance: AnalyticsService;
    private initialized = false;
    private sessionStartTime: number = Date.now();
    private assistantStartTime: number | null = null;
    private totalAssistantDuration: number = 0;

    private constructor() { }

    public static getInstance(): AnalyticsService {
        if (!AnalyticsService.instance) {
            AnalyticsService.instance = new AnalyticsService();
        }
        return AnalyticsService.instance;
    }

    public initAnalytics(): void { /* Disabled for community builds. */ }

    // --- Tracking Methods ---

    public trackAppOpen(): void {
        if (!this.initialized) return;

        this.trackEvent('app_opened');

        const hasLaunched = localStorage.getItem('natively_has_launched');
        if (!hasLaunched) {
            this.trackEvent('first_launch');
            localStorage.setItem('natively_has_launched', 'true');
        }
    }

    public trackAppClose(): void {
        if (!this.initialized) return;

        this.trackSessionDuration();
        this.trackEvent('app_closed');
    }

    public trackAssistantStart(): void {
        if (!this.initialized) return;

        this.assistantStartTime = Date.now();
        this.trackEvent('assistant_started');
    }

    public trackAssistantStop(): void {
        if (!this.initialized) return;

        if (this.assistantStartTime) {
            const duration = (Date.now() - this.assistantStartTime) / 1000;
            this.totalAssistantDuration += duration;
            this.assistantStartTime = null;
        }
        this.trackEvent('assistant_stopped');
    }

    public trackModeSelected(mode: AssistantMode): void {
        if (!this.initialized) return;

        this.trackEvent('mode_selected', { mode });
    }

    public trackModelUsed(payload: ModelUsedPayload): void {
        if (!this.initialized) return;

        this.trackEvent('model_used', payload);
    }

    public trackCopyAnswer(): void {
        if (!this.initialized) return;
        this.trackEvent('copy_answer_clicked');
    }

    public trackCommandExecuted(commandType: string): void {
        if (!this.initialized) return;
        this.trackEvent('command_executed', { command_type: commandType });
    }

    public trackConversationStarted(): void {
        if (!this.initialized) return;
        this.trackEvent('conversation_started');
    }

    public trackCalendarConnected(): void {
        if (!this.initialized) return;
        this.trackEvent('calendar_connected');
    }

    public trackMeetingStarted(): void {
        if (!this.initialized) return;
        this.trackEvent('meeting_started');
    }

    public trackMeetingEnded(): void {
        if (!this.initialized) return;
        this.trackEvent('meeting_ended');
    }

    public trackPdfExported(): void {
        if (!this.initialized) return;
        this.trackEvent('pdf_exported');
    }

    private trackSessionDuration(): void {
        const totalDuration = (Date.now() - this.sessionStartTime) / 1000;

        let currentAssistantDuration = this.totalAssistantDuration;
        if (this.assistantStartTime) {
            currentAssistantDuration += (Date.now() - this.assistantStartTime) / 1000;
        }

        const payload: SessionDurationPayload = {
            duration_seconds: Math.round(totalDuration),
            assistant_active_seconds: Math.round(currentAssistantDuration),
            idle_seconds: Math.round(totalDuration - currentAssistantDuration)
        };

        this.trackEvent('session_duration', payload);
    }

    // --- Core Event Sender ---

    private trackEvent(_eventName: AnalyticsEventName, _payload?: Record<string, any>): void {}
}

export const analytics = AnalyticsService.getInstance();
