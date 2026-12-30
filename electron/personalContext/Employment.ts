import { employmentWords, isEmployerCorrection } from '../../shared/employmentTurn';
import type { InterviewRecord } from './types';

type Employer = 'career' | 'intern';
export type Employment = {
    employer: Employer;
    focus: 'responsibilities' | 'contribution' | 'projects' | 'incident' | 'experience' | 'tenure' | 'departure' | 'details';
    correction: boolean;
    continueSubject: boolean;
};

const recent = /\b(?:last|latest|most recent|previous|prior|former|recent) (?:full time )?(?:company|employer|job|role|position|workplace|employment|organization|work)\b|\b(?:last worked|work(?:ed)? last|most recently worked|work most recently)\b/;
const overview = /\b(?:full time (?:job|role|work|experience)|professional (?:experience|background)|work experience|employment history)\b/;
const work = /\b(?:responsibilit\w*|duties|day to day|contributions?|tasks?|job description|experience|what (?:else |all |exactly )?did you (?:actually |personally |mainly |usually )?(?:do|build|work on|handle)|what were you doing|tell (?:me|us) about|describe|walk (?:me|us) through)\b/;

const contribution = /\b(?:contribut\w*|achiev\w*|accomplish\w*|add(?:ed)? value|make a difference|made a difference)\b/;
const impact = /\b(?:impact|results?|outcomes?|benefit\w*|value|difference|help(?:ed)? (?:the|your) team)\b/;
const internshipTerms = /\b(?:intern(?:ships?|s|ed|ing)?)\b/;
const experienceLength = /\bhow (?:much|many (?:years|months)(?: of)?) (?:full time |professional |work |software engineering )*experience (?:do you have|have you got)$/;

function positiveTerms(words: string) {
    return words.replace(/\b(?:not|except|excluding|instead of) (?:your |the )?internship\b/g, '');
}

export function requestsInternship(question: string) {
    return internshipTerms.test(positiveTerms(employmentWords(question)));
}

export function employmentEntry(item: InterviewRecord) {
    const internshipOnly = item.id === 'intern' || internshipTerms.test(employmentWords([item.topic, item.question, item.text].join(' ')));
    return {item, internshipOnly};
}

export function resolveEmployment(query: string, previous?: Employment): Employment | undefined {
    const words = employmentWords(query);
    const correction = isEmployerCorrection(query);
    const positive = positiveTerms(words);
    const internship = internshipTerms.test(positive);
    const expand = /^(?:tell me more|what else|go on|please elaborate|how so|expand)$/.test(words);
    const follow = expand || /\b(?:there|that (?:job|company|role)|responsibilities|duties)\b/.test(words);
    const professional = overview.test(words) && !/\b(?:how (?:many|much|long)|years|months|total)\b/.test(words);
    const aboutCompany = /\b(?:the|your) (?:company|employer|workplace)\b/.test(words);
    const refersBack = (/\b(?:that|it|this|those|these)\b/.test(words) && impact.test(words)) ||
        /^(?:what (?:was|were) the )?(?:impact|results?|outcomes?)$/.test(words);
    let employer: Employer | undefined;
    if (recent.test(words) && !internship) employer = 'career';
    else if (internship) employer = 'intern';
    else if (professional || experienceLength.test(words) ||
        (aboutCompany && (work.test(words) || contribution.test(words) || impact.test(words)))) employer = 'career';
    else if (previous && (follow || refersBack)) employer = previous.employer;
    else if (contribution.test(words) && !/\b(?:projects?|open source)\b/.test(words)) employer = 'career';
    if (!employer) return;
    const continueSubject = (expand || refersBack) && previous?.employer === employer;
    const focus = correction ? previous?.focus || 'responsibilities' :
        continueSubject ? previous.focus : employmentFocus(words);
    return {employer, focus, correction, continueSubject};
}

function employmentFocus(words: string): Employment['focus'] {
    if (experienceLength.test(words)) return 'experience';
    if (/\b(?:leave|left|leaving|quit|resign\w*|move on)\b/.test(words)) return 'departure';
    if (/\b(?:how long|when|where|which company|who was)\b/.test(words)) return 'tenure';
    if (/\b(?:production incident|technical challenge|biggest challenge|database lock)\b/.test(words)) return 'incident';
    if (/\bprojects?\b/.test(words)) return 'projects';
    if (contribution.test(words) || impact.test(words)) return 'contribution';
    if (work.test(words) || overview.test(words)) return 'responsibilities';
    return 'details';
}

export function employmentFacts(scope: Employment, eligible: InterviewRecord[], ranked: InterviewRecord[]) {
    const anchor = eligible.find(item => item.id === scope.employer);
    const related = ranked.filter(item => item !== anchor && employmentEntry(item).internshipOnly === (scope.employer === 'intern'));
    return anchor ? [anchor, ...related] : related;
}
