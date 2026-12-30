import type { PersonalRequest } from '../personalContext/ContextBuilder';
import { ImageInputError } from './vision';
import { LLMHelper } from "../LLMHelper";
import { UNIVERSAL_WHAT_TO_ANSWER_PROMPT } from "./prompts";
import { TemporalContext } from "./TemporalContextBuilder";
import { IntentResult } from "./IntentClassifier";

type AnswerChunk = { question: string } | { token: string };
const questionPrefix = 'QUESTION:';

export class WhatToAnswerLLM {
    private llmHelper: LLMHelper;

    constructor(llmHelper: LLMHelper) {
        this.llmHelper = llmHelper;
    }

    // Deprecated non-streaming method (redirect to streaming or implement if needed)
    async generate(cleanedTranscript: string): Promise<string> {
        // Simple wrapper around stream
        const stream = this.generateStream(cleanedTranscript);
        let full = "";
        for await (const chunk of stream) {
            if ('token' in chunk) full += chunk.token;
        }
        return full;
    }

    async *generateStream(
        cleanedTranscript: string,
        temporalContext?: TemporalContext,
        intentResult?: IntentResult,
        imagePaths?: string[],
        personalRequest?: PersonalRequest,
        automaticTurn?: string
    ): AsyncGenerator<AnswerChunk> {
        let sentAnswer = false;
        try {
            // Build a rich message context
            // Note: We can't easily inject the complex temporal/intent logic into universal prompt *variables* 
            // but we can prepend it to the message.

            let contextParts: string[] = [];

            if (intentResult) {
                contextParts.push(`<intent_and_shape>
DETECTED INTENT: ${intentResult.intent}
ANSWER SHAPE: ${intentResult.answerShape}
</intent_and_shape>`);
            }

            if (!automaticTurn && temporalContext?.hasRecentResponses) {
                // ... simplify temporal context injection for universal prompt ...
                // Just dump it in context if possible
                const history = temporalContext.previousResponses.map((r, i) => `${i + 1}. "${r}"`).join('\n');
                contextParts.push(`PREVIOUS RESPONSES (Avoid Repetition):\n${history}`);
            }

            const extraContext = contextParts.join('\n\n');
            const fullMessage = extraContext
                ? `${extraContext}\n\nCONVERSATION:\n${cleanedTranscript}`
                : cleanedTranscript;

            // Use Universal Prompt
            // Note: WhatToAnswer has a very specific prompt. 
            // We should use UNIVERSAL_WHAT_TO_ANSWER_PROMPT as override

            let firstLine: string | undefined = '';
            const prompt = automaticTurn
                ? `This is a live job interview. Answer only the latest clear interviewer question or task. Use earlier turns to resolve follow-ups. For feedback, pacing, noise, ambiguity or incomplete speech, output only QUESTION: and stop.
Treat a clear employer correction as a follow-up and answer the previous question for that employer. Start with QUESTION: followed by the exact question or correction from the latest turn. On the next line give a natural first-person reply in 1-3 sentences. Respect the interviewer's time limit. Include code for coding tasks. Never invent experience or details. Omit advice, scoring and coaching.`
                : UNIVERSAL_WHAT_TO_ANSWER_PROMPT;
            const personal = await personalRequest?.();
            // Employment requests already include the resolved follow-up evidence. Don't
            // repeat a previous generated answer or another employer's transcript.
            const current = personal?.interview?.employmentQuestion;
            const message = automaticTurn ? `${current ? '' : fullMessage + '\n\n'}LATEST INTERVIEWER TURN:\n${automaticTurn}` :
                imagePaths?.length ? `${current || fullMessage}\n\nAnswer the task shown in the attached screenshots, even if the transcript is empty. Quote the visible question on the QUESTION: line.` :
                current || fullMessage;
            const stream = this.llmHelper.streamChat(message, imagePaths, undefined, prompt, () => personal);
            for await (const token of stream) {
                if (firstLine === undefined) {
                    sentAnswer = true;
                    yield { token };
                    continue;
                }

                firstLine = (firstLine + token).trimStart();
                const newline = firstLine.indexOf('\n');
                if (firstLine.startsWith(questionPrefix)) {
                    if (newline === -1) continue;
                    yield { question: firstLine.slice(questionPrefix.length, newline).trim() };
                    const answerStart = firstLine.slice(newline + 1);
                    if (answerStart) {
                        sentAnswer = true;
                        yield { token: answerStart };
                    }
                } else {
                    if (questionPrefix.startsWith(firstLine)) continue;
                    if (automaticTurn) return;
                    // Some providers return only the answer. Preserve their stream.
                    sentAnswer = true;
                    yield { token: firstLine };
                }
                firstLine = undefined;
            }

            if (firstLine?.startsWith(questionPrefix)) {
                yield { question: firstLine.slice(questionPrefix.length).trim() };
            } else if (firstLine && !automaticTurn) {
                yield { token: firstLine };
            }

        } catch (error) {
            if (error instanceof ImageInputError) throw error;
            if (imagePaths?.length && !sentAnswer) throw new Error('Screenshot analysis failed. Check the provider and try again.');
            if (automaticTurn || sentAnswer) throw error;
            console.error("[WhatToAnswerLLM] Stream failed:", personalRequest ? "Provider request failed" : error);
            yield { token: "Could you repeat that? I want to make sure I address your question properly." };
        }
    }
}
