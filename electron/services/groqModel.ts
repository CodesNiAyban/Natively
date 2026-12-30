export const GROQ_MODEL = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';

export function resolveGroqModel(id: string): string {
    return id === 'llama' || id === 'llama-3.3-70b-versatile' || id.includes('llama-4-scout-') ? GROQ_MODEL : id;
}
