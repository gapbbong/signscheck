/**
 * 올린 PDF가 어떤 유형인지 자동으로 판별한다.
 *  - roster      : 명렬형 (전체 명단, 서명 열 없음)
 *  - meeting     : 회의형 (참석자 + 서명 열)
 *  - form        : 학생/보호자 2명 서명형
 *  - form-choice : 참여/불참 체크 후 학생/보호자 서명형
 */
import { detectDocumentType, extractSingleSigner, PDFTextItem } from '@/lib/pdf-parser';
import { adaptPdfJsItems, detectFormLayout } from '@/lib/pdf-form-detect';

export type DocKind = 'roster' | 'meeting' | 'single' | 'form' | 'form-choice';

export const DOC_KIND_INFO: Record<DocKind, { label: string; hint: string }> = {
    roster: { label: '명렬형', hint: '교사 전체가 나열된 명단 (서명 열 없음)' },
    meeting: { label: '회의형', hint: '참석자 + 서명 열이 있는 회의록' },
    single: { label: '서명 1명형', hint: '서명 칸이 하나뿐인 동의서·확인서 (이름 옆 서명)' },
    form: { label: '학생·학부모 2명형', hint: '학생과 보호자가 각각 서명하는 서식' },
    'form-choice': { label: '참석/불참 체크 + 학생·학부모 2명형', hint: '참여/불참을 표시한 뒤 학생과 보호자가 서명하는 서식' },
};

/** 첫 장의 글자 좌표로 학생/보호자 서명 칸과 참여/불참 칸이 있는지 본다. 읽기에 실패하면 null. */
export async function detectFormKind(file: File): Promise<'form' | 'form-choice' | null> {
    try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
        const pdf = await pdfjsLib.getDocument(await file.arrayBuffer()).promise;
        const page = await pdf.getPage(1);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const items = adaptPdfJsItems(tc.items as unknown as { str: string; transform: number[]; width: number; height: number }[], vp.height);
        const layout = detectFormLayout(items, vp.width, vp.height);
        const roles = new Set(layout.fields.filter(f => f.kind === 'sign').map(f => (f as { role: string }).role));
        if (!(roles.has('student') && roles.has('guardian'))) return null;
        return layout.fields.some(f => f.kind === 'choice') ? 'form-choice' : 'form';
    } catch (e) {
        console.warn('form detect failed', e);
        return null;
    }
}

export async function detectDocKind(file: File, items: PDFTextItem[]): Promise<DocKind> {
    const form = await detectFormKind(file);
    if (form) return form;
    if (extractSingleSigner(items)) return 'single';
    return detectDocumentType(items) === 'signature' ? 'meeting' : 'roster';
}
