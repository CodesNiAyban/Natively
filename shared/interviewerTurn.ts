import { isEmployerCorrection } from './employmentTurn';

function normalize(text: string) {
    return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const acknowledgment = /^(?:[hm]+|u+h+|u+m+|huh|ah+|oh+|erm+|yeah|yep|yes|ok(?:ay)?|right|sure|cool|great|thanks|alright|music|applause|silence|laughter|noise|blah|ha+|wow|yup)$/;

export function isAcknowledgment(text: string) {
    const words = normalize(text).replace(/\b(?:got it|i see|thank you|all right|sounds good|thanks for watching)\b/g, ' ').trim();
    return !words || /^(?:you|the|and|so|i|we|it|that|uh huh|you know|go ahead|next question|can you|could you)$/.test(words)
        || words.split(/\s+/).every(word => acknowledgment.test(word));
}

// A time limit and a start cue can arrive as separate final captions.
// Keep them in the model context, but classify the question they follow.
const startCue = /^(?:go )?when(?:ever)? (?:you re |you are )?ready$/;
const timeLimit = /^(?:(?:under|in|within|you have|keep it under) )?(?:\d+|one|two|three|five|ten|fifteen|twenty|thirty|forty five|sixty|ninety) (?:seconds?|minutes?)$/;

// Only send a new interview question or a concrete task to the reply model.
export function shouldSuggestReply(turn: string) {
    if (isAcknowledgment(turn)) return false;
    if (isEmployerCorrection(turn)) return true;
    const parts = turn.split(/[.!?。！？\n]+/).map(normalize).filter(part => !isAcknowledgment(part));
    while (parts.length && (startCue.test(parts[parts.length - 1]) || timeLimit.test(parts[parts.length - 1]))) {
        parts.pop();
    }
    const last = parts[parts.length - 1];
    if (!last) return false;
    if (/\b(?:go (?:ahead|when)|when(?:ever)? you re ready|ready (?:to|for)|one more question|next question|stop here|stop there|take your time|seconds? (?:left|remaining)|let s (?:continue|move on)|can you hear me)\b/.test(last)) return false;
    if (/^(?:why|how|why not|how so|what else|what happened next|any examples|tell me more|go on|please elaborate)$/.test(last)) return true;
    if (/\b(?:and|or|but|because|the|your|with|about|to|of|if|can you|could you|how do you)$/.test(last)) return false;
    if (/[^\x00-\x7F]/.test(last) && /[?？]/.test(turn)) return true;
    const words = last.split(' ');
    if (words.length < 3 || new Set(words).size < 3) return false;
    if (/\b(?:how|why|what|when|where|which|who|whose)\b/.test(last) && /\b(?:did|do|does|are|was|were|will|would|could|can|should|have|has|is|s|about|if|makes|happened|went|led|motivates|interests|challenges|kind|role|tools|approach)\b/.test(last)) return true;
    if (/\b(?:can|could|would|did|do|have|are|will|should|were) you\b/.test(last)) return true;
    if (/\b(?:tell (?:me|us)|walk (?:me|us) through|give (?:me|us)|show (?:me|us)|talk (?:me|us) through)\b/.test(last)) return true;
    if (/^(?:(?:so|please|now|okay|and|then) )*(?:describe|explain|compare|implement|design|write|solve|build|find|calculate|discuss|demonstrate|share|summarize|outline|provide|imagine|suppose)\b/.test(last)) return true;
    return /[?？]\s*$/.test(turn) && /^(?:what|when|where|which|who|why|how|is|are|has|does|did|would|could|can|any)\b/.test(last);
}

export function isGroundedQuestion(question: string, turn: string) {
    const quote = normalize(question);
    if (!shouldSuggestReply(question) || !(' ' + normalize(turn) + ' ').includes(' ' + quote + ' ')) return false;
    const words = quote.split(' ');
    if (words.length >= 3 && new Set(words).size === 1) return false;
    return !/\b(?:and|or|but|because|the|your|with|about|to|of|if|can you|could you|how do you)$/.test(quote);
}
