import { createHash, randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { fields, MAX_BACKUP_BYTES, record, validateSettings } from './ProfileStore';
import { MAX_SOURCE, personalFields, type KnowledgeSource, type PersonalImport } from './types';

const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

export async function importPersonalFile(path: string, existing: KnowledgeSource[]): Promise<PersonalImport> {
    const extension = extname(path).toLowerCase();
    if (!['.pdf', '.docx', '.txt', '.md', '.markdown', '.json'].includes(extension)) {
        throw new Error('Choose a PDF, DOCX, TXT, Markdown, or JSON file.');
    }
    const file = await open(path, 'r');
    let bytes: Buffer;
    try {
        const limit = extension === '.json' ? MAX_BACKUP_BYTES : MAX_DOCUMENT_BYTES;
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > limit) throw new Error(extension === '.json' ? 'JSON files must be 32 MB or smaller.' : 'Documents must be 15 MB or smaller.');
        bytes = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
        if (bytesRead !== stat.size) throw new Error('The file changed during import. Try again.');
        bytes = bytes.subarray(0, bytesRead);
    } finally {
        await file.close();
    }
    const fallbackName = basename(path, extname(path)).slice(0, 160);
    if (extension === '.json') {
        let value: unknown;
        try { value = JSON.parse(decodeText(bytes)); } catch { throw new Error('The file does not contain valid JSON.'); }
        const data = record(value);
        if ('version' in data) return { kind: 'backup', settings: validateSettings(data) };
        const imported = fields(data.fields ?? data, personalFields);
        if (Object.keys(imported).length === 0) throw new Error('No recognized personal profile fields were found.');
        const name = typeof data.name === 'string' ? data.name.trim().slice(0, 160) : '';
        return { kind: 'profile', profile: { id: randomUUID(), name: name || fallbackName || 'Imported profile', fields: imported } };
    }

    const digest = createHash('sha256').update(extension).update(bytes).digest('hex');
    const cached = existing.find(source => source.digest === digest);
    if (cached) return { kind: 'source', source: { ...cached } };

    let text: string;
    try {
        if (extension === '.pdf') {
            const { PDFParse } = await import('pdf-parse');
            const parser = new PDFParse({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false });
            try {
                const result = await parser.getText();
                text = result.pages.map(page => page.text).join('\n\n');
            } finally {
                await parser.destroy();
            }
        } else if (extension === '.docx') {
            const { extractRawText } = await import('mammoth');
            text = (await extractRawText({ buffer: bytes })).value;
        } else {
            text = decodeText(bytes);
        }
    } catch {
        throw new Error('Could not extract text. Check that the file is readable, supported, and unlocked.');
    }
    text = text.trim();
    if (!text) throw new Error(extension === '.pdf'
        ? 'This PDF has no extractable text. Use a text-based PDF or paste the text manually.'
        : 'The file contains no text.');
    if (text.length > MAX_SOURCE) throw new Error('Extracted text exceeds 500,000 characters. Split the document before importing.');
    return {
        kind: 'source',
        source: { id: randomUUID(), name: fallbackName || 'Imported document', text, digest, enabled: true, category: 'Resume', companyId: null },
    };
}

function decodeText(bytes: Buffer): string {
    const utf16LE = bytes[0] === 0xff && bytes[1] === 0xfe;
    const utf16BE = bytes[0] === 0xfe && bytes[1] === 0xff;
    return new TextDecoder(utf16LE ? 'utf-16le' : utf16BE ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes);
}

