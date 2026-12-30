import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { ChatCompletionMessageParam } from 'groq-sdk/resources/chat/completions';
import { GROQ_IMAGE_LIMIT, GROQ_VISION_MODEL } from '../../shared/visionModels';

// Only fixed messages may reach the overlay. SDK errors can include prompts,
// images, account IDs and credentials.
export class ScreenshotError extends Error {}
export class ImageInputError extends ScreenshotError {}

export function screenshotError(error: unknown, provider = 'The AI provider'): ScreenshotError | undefined {
    if (error instanceof ScreenshotError) return error;
    if (!error || typeof error !== 'object' || !('status' in error)) return;
    switch (error.status) {
        case 429:
            return new ScreenshotError(`${provider} reached a screenshot rate limit. Wait a minute and retry, or choose another vision provider.`);
        case 401:
        case 403:
            return new ScreenshotError(`${provider} denied screenshot access. Check the API key and model permissions in Settings.`);
        case 413:
            return new ScreenshotError('The screenshot request is too large. Select a smaller area or send fewer images.');
    }
}

// Keep original screenshot pixels for code and small type. Only compress large
// captures so three base64 images and the prompt fit Groq's 20 MB request limit.
async function readImage(path: string) {
    try {
        const bytes = await readFile(path);
        const image = sharp(bytes);
        const {format} = await image.metadata();
        if (format !== 'png' && format !== 'jpeg' && format !== 'webp') {
            throw new ImageInputError('Attach a PNG, JPEG or WebP screenshot.');
        }
        if (bytes.length <= 4_500_000) return {mimeType: 'image/' + format, data: bytes.toString('base64')};
        const smaller = await image.rotate().resize(2560, 2560, {fit: 'inside', withoutEnlargement: true})
            .jpeg({quality: 90}).toBuffer();
        if (smaller.length > 4_500_000) throw new ImageInputError('Capture a smaller part of the screen and try again.');
        return {mimeType: 'image/jpeg', data: smaller.toString('base64')};
    } catch (error) {
        if (error instanceof ImageInputError) throw error;
        throw new ImageInputError('A screenshot could not be read. Capture it again before sending.');
    }
}

export async function geminiContents(text: string, paths: string[] = []) {
    const images = await Promise.all(paths.map(readImage));
    return [{text}, ...images.map(inlineData => ({inlineData}))];
}

export async function groqVisionRequest(text: string, paths: string[], system?: string) {
    if (!paths.length || paths.length > GROQ_IMAGE_LIMIT) {
        throw new ImageInputError(`Groq accepts 1 to ${GROQ_IMAGE_LIMIT} screenshots per message.`);
    }
    const images = await Promise.all(paths.map(readImage));
    const messages: ChatCompletionMessageParam[] = [];
    if (system) messages.push({role: 'system', content: system});
    messages.push({role: 'user', content: [
        {type: 'text', text},
        ...images.map(({mimeType, data}) => ({
            type: 'image_url' as const, image_url: {url: `data:${mimeType};base64,${data}`}
        }))
    ]});
    // Groq can reject a request before generation when its estimated output
    // exceeds the Qwen account limit of 1,000 output tokens per minute.
    return {model: GROQ_VISION_MODEL, messages, reasoning_effort: 'none' as const,
        temperature: 0.3, max_completion_tokens: 900};
}
