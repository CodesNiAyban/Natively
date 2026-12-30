export function employmentWords(text: string) {
    return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
        .replace(/\bcompnay\b/g, 'company');
}

export function isEmployerCorrection(turn: string) {
    const words = employmentWords(turn);
    return /^(?:no )?(?:thats|that (?:is|was)) your (?:last|previous|most recent) (?:company|employer|job|role)$/.test(words);
}
