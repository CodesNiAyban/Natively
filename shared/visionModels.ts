export const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
export const GROQ_IMAGE_LIMIT = 3;
export const GEMINI_FLASH_LITE = 'gemini-3.1-flash-lite';

export function resolveGeminiModel(id: string) {
    return id === 'gemini-3.1-flash-lite-preview' || id === 'models/gemini-3.1-flash-lite-preview'
        ? GEMINI_FLASH_LITE : id;
}

export function isGroqCloudModel(id: string) {
    return id === GROQ_VISION_MODEL || id.startsWith('openai/gpt-oss-') ||
        id.startsWith('llama-') || id.startsWith('mixtral-') || id.startsWith('gemma-');
}
