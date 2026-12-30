const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RestSTT } = require('../dist-electron/electron/audio/RestSTT');
const { isAcknowledgment, isGroundedQuestion, shouldSuggestReply } = require('../dist-electron/shared/interviewerTurn');
const { GroqAudioBudget } = require('../dist-electron/electron/audio/GroqAudioBudget');

test('filters acknowledgments without dropping a follow-up question', () => {
    for (const phrase of ['Mm-hmm.', 'mm hmm', 'Mhm', 'Uh huh, yeah.', 'Okay, got it.', '[Music]']) {
        assert.ok(isAcknowledgment(phrase), phrase);
    }
    assert.ok(!isAcknowledgment('Mm hmm, why did you choose that?'));
    assert.ok(isGroundedQuestion('Why?', 'Okay, why?'));
    assert.ok(!isGroundedQuestion('Tell me about your team.', 'some unrelated noise'));
    assert.ok(!isGroundedQuestion('How did you handle the', 'How did you handle the'));
});

test('interview feedback, fragments and pacing instructions do not request an answer', () => {
    for (const text of ['you', 'Hmm hmm', 'seconds, go when ready.', 'Go ahead.', 'Are you ready for the next question?',
        "Nice. That's clear and grounded. You showed evaluation. One more question or stop there. there.",
        'It was a difficult decision.', 'How did you handle the']) {
        assert.equal(shouldSuggestReply(text), false, text);
        assert.equal(isGroundedQuestion(text, text), false, text);
    }
    for (const text of ['Why?', 'How so?', 'Tell me about yourself.', 'How did you handle the migration?',
        'Mm hmm, why did you choose that?', 'Could you explain that decision?', 'What about scaling?']) {
        assert.ok(shouldSuggestReply(text), text);
    }
});

test('explicit employer corrections count as follow-ups, but unrelated statements do not', () => {
    for (const turn of ["That\x27s your last company", "That was your previous employer"]) {
        assert.ok(shouldSuggestReply(turn), turn);
        assert.ok(isGroundedQuestion(turn,turn), turn);
    }
    for (const turn of ['No.', 'At some point.', 'That was interesting.', 'No in general.', 'Your last company was']) {
        assert.equal(shouldSuggestReply(turn),false,turn);
    }
});

test('a question followed by pacing cues produces one automatic reply', async () => {
    const { IntelligenceEngine } = require('../dist-electron/electron/IntelligenceEngine');
    const { SessionTracker } = require('../dist-electron/electron/SessionTracker');
    const question = 'Tell me about a time you had to learn something new fast to deliver.';
    const cues = "Under thirty seconds. Go when you're ready.";
    const turn = question + ' ' + cues;
    assert.equal(shouldSuggestReply(cues), false);
    assert.equal(shouldSuggestReply('Nice work. ' + cues), false);
    assert.equal(shouldSuggestReply(question + ' Under 30 seconds.'), true);
    assert.equal(shouldSuggestReply(question + ' Actually, stop there.'), false);
    const requests = [];
    const engine = new IntelligenceEngine({
        async *streamChat(message) {
            requests.push(message);
            yield 'QUESTION: ' + question + '\n';
            yield 'I learned a new framework for a deadline.';
        },
    }, new SessionTracker());
    const replies = [];
    engine.on('suggested_answer', (answer, prompt) => replies.push(prompt));
    for (const text of [question, cues]) {
        engine.handleTranscript({ speaker: 'interviewer', text, final: true, timestamp: Date.now() });
    }
    await engine.runWhatShouldISay(undefined, 0.8, undefined, undefined, turn);
    await engine.runWhatShouldISay(undefined, 0.8, undefined, undefined, cues);
    assert.equal(requests.length, 1);
    assert.ok(requests[0].includes(turn));
    assert.deepEqual(replies, [question]);
});

test('interviewer uploads stay within the rolling minute budget', () => {
    const budget = new GroqAudioBudget();
    for (let i = 0; i < 19; i++) assert.equal(budget.reserve(i * 3000), 0);
    assert.equal(budget.reserve(55000), 5000);
    assert.equal(budget.reserve(60000), 0);
});

test('Groq 429 buffers the failed audio and resumes with one final transcript', async t => {
    const speech = new RestSTT('groq', 'mock', undefined, undefined, true);
    const transcripts = [];
    const delays = [];
    const uploads = [];
    speech.on('transcript', segment => transcripts.push(segment));
    speech.on('caption-delay', message => delays.push(message));
    speech.uploadAudio = async wav => {
        uploads.push(wav.length - 44);
        if (uploads.length === 1) {
            throw Object.assign(new Error('rate limited'), { isAxiosError: true, response: { status: 429, headers: { 'retry-after': '1' } } });
        }
        return 'How did you handle the migration?';
    };
    speech.start();
    t.after(() => speech.stop());
    speech.write(Buffer.alloc(32000, 12));
    await speech.flushAndUpload();
    speech.write(Buffer.alloc(32000, 15));
    speech.notifySpeechEnded();
    await new Promise(resolve => setTimeout(resolve, 1200));
    assert.match(delays[0], /rate limit/);
    assert.deepEqual(uploads, [32000, 64000]);
    assert.equal(transcripts.length, 1);
    assert.ok(transcripts[0].isFinal);
});

test('continuous Groq audio produces one final turn without uploading earlier chunks again', async t => {
    const speech = new RestSTT('groq', 'mock', 'whisper-large-v3', undefined, true);
    const transcripts = [];
    const sizes = [];
    speech.on('transcript', segment => transcripts.push(segment));
    speech.uploadAudio = async wav => {
        sizes.push(wav.length - 44);
        return 'part' + sizes.length;
    };
    speech.start();
    t.after(() => speech.stop());
    const fiveSeconds = Buffer.alloc(16000 * 2 * 5, 12);
    for (let index = 0; index < 12; index++) {
        speech.write(fiveSeconds);
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(transcripts.length, 12);
    assert.ok(transcripts.every(segment => !segment.isFinal));
    speech.notifySpeechEnded();
    await new Promise(resolve => setTimeout(resolve, 750));
    assert.deepEqual(sizes, Array(12).fill(fiveSeconds.length));
    assert.equal(transcripts.filter(segment => segment.isFinal).length, 1);
    assert.equal(transcripts.at(-1).text, sizes.map((_, index) => 'part' + (index + 1)).join(' '));
});
