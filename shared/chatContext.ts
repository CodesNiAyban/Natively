interface ChatMessage {
    role: 'user' | 'system' | 'interviewer';
    text: string;
    hasScreenshot?: boolean;
    understoodQuestion?: string;
    isStreaming?: boolean;
}

// Keep meeting recall on the transcript path, even when it refers to "that".
function refersToAnswer(question: string) {
    const text = question.trim().toLowerCase().replace(/[\s‐‑-]+/g, ' ');
    if (/\b(meeting|transcript|recap|action items?|what (did|have) (we|they|the interviewer)|who said)\b/.test(text)) return false;
    const reference = /\b(it|its|that|this|those|them)\b/.test(text);
    return /\b(line by line|step by step|each line|every line|line \d+|dry run|time complexity|space complexity)\b/.test(text)
        || /\b(the|your|this|that|previous|above) (code|solution|answer|example|approach|function|algorithm|screenshot)\b/.test(text)
        || (reference && /\b(explain|work|works|break|simplify|rewrite|optimize|translate|convert|change|walk|why|how|do it)\b/.test(text))
        || /^(why|how|explain|continue|elaborate|tell me more|go on)[?.!]*$|^(what about|how about)\b/.test(text);
}

// Only a completed chat answer can anchor a follow-up. Live transcripts use
// separate speaker labels and must not become general-purpose chat history.
export function isChatFollowUp(question: string, context?: string) {
    return !!context && /^Assistant: /m.test(context) && refersToAnswer(question);
}

export function buildChatContext(messages: readonly ChatMessage[], question: string) {
    const turns = messages.filter(m => !m.isStreaming && m.text.trim()).slice(-20);
    // Keep the original solution across a chain of follow-ups, stopping at
    // the latest independent question or screenshot.
    let start = 0;
    if (refersToAnswer(question)) {
        for (let i = turns.length - 1; i >= 0; i--) {
            const turn = turns[i];
            if (turn.role === 'user' && (turn.hasScreenshot || !refersToAnswer(turn.text))) {
                start = i;
                break;
            }
            if (turn.understoodQuestion) {
                start = turns[i - 1]?.hasScreenshot ? i - 1 : i;
                break;
            }
        }
    }
    return turns.slice(start).map(m => {
        if (m.role === 'user') return `User: ${m.hasScreenshot ? '[Screenshot] ' : ''}${m.text}`;
        if (m.role === 'interviewer') return `Interviewer: ${m.text}`;
        const question = m.understoodQuestion ? `Question: ${m.understoodQuestion}\n` : '';
        return `${question}Assistant: ${m.text}`;
    }).join('\n');
}
