import type { Preferences } from './types';

export const preferencePresets: Record<string, Preferences> = {
    'Live interview': {
        communication: 'Natural, conversational English. Be straightforward and confident. Avoid robotic or overly formal language, complex vocabulary, corporate buzzwords, and unnecessary repetition of the question.',
        length: 'Simple questions: 1–3 sentences. Introductions: 20–30 seconds. Technical explanations: 30–60 seconds depending on complexity. Expand only when needed.',
        depth: 'Explain practical purpose, implementation decisions and trade-offs. Discuss time and space complexity for coding questions where appropriate. Favor maintainable, readable, production-quality code.',
        programming: 'TypeScript unless the question requests another language.',
        language: 'English',
        examples: 'Include a relevant example when helpful.',
        behavioral: 'Use concise STAR when appropriate.',
        voice: 'Use first person for supported personal experience and an explanatory style for technical explanations.',
        custom: 'Base personal claims on verified sources. Avoid inventing experience, metrics or familiarity with technologies. Connect unfamiliar technologies to related concepts. Choose relevant projects. Prioritize the selected job description, connect actual experience to its requirements, and distinguish verified company facts from assumptions.',
    },
    'Technical interview': {
        communication: 'Clear and conversational.',
        depth: 'Explain the implementation, alternatives, trade-offs, and complexity where applicable.',
        examples: 'Give a short example when useful.',
        voice: 'Prefer an explanatory style.',
    },
};

// Only upgrade the exact wording from the original seeded profile, preserving user edits.
export function livePreferences(saved: Preferences): Preferences {
    const result = {...saved};
    if (saved.custom === 'Never present an invented incident, result, responsibility, skill, or company detail as fact. For mock practice, a clearly labeled hypothetical is fine. Connect the answer to the role only when relevant and distinguish what I built from team work.') {
        result.custom = 'Answer the interviewer directly. Never invent incidents, results, responsibilities, skills or company details. Connect the answer to the role when relevant and distinguish my work from team outcomes.';
    }
    if (saved.depth === 'Explain practical purpose, implementation decisions and trade-offs. Discuss time and space complexity for coding practice where appropriate. Favor maintainable, readable, production-quality code.') {
        result.depth = preferencePresets['Live interview'].depth;
    }
    return result;
}
