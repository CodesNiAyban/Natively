export const personalFields = {
    fullName: 'Full name', summary: 'Professional summary', education: 'Education',
    employment: 'Employment history', skills: 'Technical skills', languages: 'Programming languages',
    frameworks: 'Frameworks', databases: 'Databases', professionalProjects: 'Professional projects',
    personalProjects: 'Personal projects', achievements: 'Achievements', strengths: 'Strengths',
    improvements: 'Areas for improvement', objectives: 'Career objectives', background: 'Additional background',
};

export const companyFields = {
    company: 'Company name', position: 'Position', description: 'Job description',
    requiredSkills: 'Required skills', qualifications: 'Preferred qualifications', background: 'Company background',
    products: 'Products and services', technologies: 'Technologies', preparation: 'Interview preparation notes',
    questions: 'Potential interview questions', experience: 'Relevant personal experience', custom: 'Additional context',
};

export const preferenceFields = {
    communication: 'Communication style', length: 'Response length', depth: 'Technical depth',
    programming: 'Preferred programming language', language: 'Response language', examples: 'Use of examples',
    behavioral: 'Behavioral answer structure', voice: 'First-person or explanatory style', custom: 'Additional instructions',
};

export const categories = [
    'Resume', 'Employment experience', 'Project documentation', 'Technical knowledge',
    'Interview preparation notes', 'Company research', 'Job description', 'Personal instructions',
    'Behavioral question examples',
] as const;

type Values<T> = Partial<Record<keyof T, string>>;
export type PersonalFields = Values<typeof personalFields>;
export type CompanyFields = Values<typeof companyFields>;
export type Preferences = Values<typeof preferenceFields>;

export interface Profile<T> { id: string; name: string; fields: T }
export interface KnowledgeSource {
    id: string;
    name: string;
    text: string;
    category: typeof categories[number];
    enabled: boolean;
    companyId: string | null;
    digest?: string;
}

export const DEFAULT_BUDGET = 3200;
export const MIN_BUDGET = 512;
export const MAX_BUDGET = 8192;
export const MAX_FIELD = 16000;
export const MAX_SOURCE = 500000;
export const MAX_RECORDS = 100;

export interface PersonalSettings {
    version: 1;
    enabled: boolean;
    budget: number;
    personalId: string | null;
    companyId: string | null;
    profiles: Profile<PersonalFields>[];
    companies: Profile<CompanyFields>[];
    sources: KnowledgeSource[];
    preferences: Preferences;
}

export interface PersonalStatus {
    enabled: boolean;
    sessionOpen: boolean;
}

export interface PersonalSnapshot {
    settings: PersonalSettings;
    revision: number;
    recovered: boolean;
}

export interface InterviewRecord {
    id: string;
    kind: 'profile' | 'answer_example' | 'scenario' | 'preference';
    topic: string;
    text: string;
    question?: string;
    source: string;
    source_questions: string[];
    status: 'pending' | 'approved' | 'rejected';
    localOnly: boolean;
}

export interface InterviewOptions { enabled: boolean; fallback: boolean }
export interface InterviewDebug {
    route: string;
    scope: string;
    selected: string[];
    example?: string;
    excluded: Record<string, number>;
    mode: 'keyword' | 'hybrid' | 'bypass';
    tokens: number;
    retrievalMs: number;
    firstTokenMs?: number;
}
export interface InterviewSnapshot {
    profileId: string;
    revision: number;
    originalPrompt?: string;
    customPrompt?: string;
    options: InterviewOptions;
    records: InterviewRecord[];
    debug?: InterviewDebug;
}
export interface InterviewPreview {
    token: string;
    added: number;
    unchanged: number;
    pending: number;
    conflicts: string[];
    facts: InterviewRecord[];
}
export type InterviewAction =
    | { type: 'create' }
    | { type: 'import'; token: string }
    | { type: 'prompt'; text: string }
    | { type: 'add'; text: string; question?: string; kind?: 'profile' | 'answer_example' | 'scenario' }
    | { type: 'edit'; id: string; text: string; question?: string }
    | { type: 'approve' | 'reject' | 'delete' | 'privacy'; id: string }
    | { type: 'options'; options: InterviewOptions };

export interface PersonalBlock {
    text: string;
    language?: string;
    debug?: InterviewDebug;
    interview?: {
        instruction: string;
        employmentQuestion?: string;
        fallback: boolean;
        firstToken: () => void;
        valid: () => boolean;
    };
}

export type PersonalImport =
    | { kind: 'source'; source: KnowledgeSource }
    | { kind: 'profile'; profile: Profile<PersonalFields> }
    | { kind: 'backup'; settings: PersonalSettings };

export interface PersonalIntelligenceAPI {
    interviewRead(): Promise<InterviewSnapshot>;
    interviewPreview(): Promise<InterviewPreview | undefined>;
    interviewChange(profileId: string, revision: number, action: InterviewAction): Promise<InterviewSnapshot>;
    interviewExport(): Promise<boolean>;
    read(): Promise<PersonalSnapshot>;
    save(settings: PersonalSettings, revision: number): Promise<PersonalSnapshot>;
    status(): Promise<PersonalStatus>;
    onStatus(callback: (status: PersonalStatus) => void): () => void;
    preview(question: string, useSession: boolean): Promise<PersonalBlock | undefined>;
    importFile(): Promise<PersonalImport | undefined>;
    exportFile(): Promise<boolean>;
}
