// [SSR Fix] Remove top-level pdfjsLib import to avoid DOMMatrix error during build

export interface PDFTextItem {
    str: string;
    x: number;
    y: number;
    width: number;
    height: number;
    page: number;
}

/**
 * Extract structured text with coordinates from PDF
 */
export async function extractStructuredTextFromPDF(file: File): Promise<PDFTextItem[]> {
    // [SSR Fix] Lazy load pdfjsLib
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;

    const allItems: PDFTextItem[] = [];
    const maxPages = Math.min(pdf.numPages, 3);

    for (let i = 1; i <= maxPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();

        textContent.items.forEach((item: any) => {
            const transform = item.transform;
            const tx = (transform && Array.isArray(transform)) ? transform[4] : 0;
            const ty = (transform && Array.isArray(transform)) ? transform[5] : 0;

            if (item.str && item.str.trim().length > 0) {
                allItems.push({
                    str: item.str.trim(),
                    x: tx,
                    y: ty,
                    width: item.width || 0,
                    height: item.height || 0,
                    page: i
                });
            }
        });
    }

    return allItems;
}

/**
 * Spatial Name Extractor (Grid Search)
 */
// Signature-cell markers. A name is almost always the cell immediately to the
// left of one of these on the same row, which is a far more reliable signal
// than header labels (which vary wildly across documents, e.g. "참 석 자 명 단").
const SIGN_CELL_MARKERS = new Set([
    '서명', '서명란', '서명본', '서명본란', '(인)', '인', '인장', '사인', '싸인'
]);

// [Hybrid] Two document shapes need different extraction strategies:
//  - 'signature' (회의록형): a small attendee list at the top with a 서명 column.
//    The reliable signal is the signature cells themselves; names are the cell
//    to the left of each 서명. Body prose below must be ignored.
//  - 'roster' (명렬표형): a full grid of every staff member across the page(s),
//    with NO 서명 column (columns headed 교사명/성명/행정실 etc.). Here almost
//    every short Korean token IS a name, so a global grid scan is correct and
//    captures all columns (the column-anchor scan misses non-교사명 columns).
export type ParseMode = 'auto' | 'signature' | 'roster';

/**
 * Auto-detect the document shape. Presence of any signature cell means it's a
 * signature-column attendee list; otherwise treat it as a full roster.
 */
// Labels that introduce a top-of-document attendee block (회의록형). Names sit
// in the cells to the RIGHT of one of these, spanning a row or two at the very
// top — never a full-page grid.
const PARTICIPANT_LABELS = new Set([
    '참석자', '참석위원', '참여자', '출석자', '참석', '참석인원', '참석자명단'
]);

export function detectDocumentType(items: PDFTextItem[]): 'signature' | 'roster' {
    const hasSignatureCells = items.some(item => SIGN_CELL_MARKERS.has(item.str.replace(/\s+/g, '')));
    if (hasSignatureCells) return 'signature';
    // A "참석자" label with no signature column is still a meeting-minutes sheet
    // (names in a small top block), not a full staff roster. If the top-block
    // extractor can pull a real attendee list out of it, treat it as 'signature'
    // so the page-wide roster scan (which scrapes body prose) never runs.
    if (extractNamesFromParticipantBlock(items).length >= 2) return 'signature';
    return 'roster';
}

// Small set of non-name cells that can sit inside the top attendee block.
const BLOCK_NOISE = new Set([
    '장소', '일시', '장 소', '일 시', '성명', '서명', '소속', '직위', '직급', '직책',
    '연락처', '비고', '구분', '부서', '회의명', '안건', '날짜', '참석', '참석자',
    '참여자', '출석자', '참석위원', '불참자', '불참', '작성자', '기록자'
]);

// A row cell that means "the attendee block is over" — body prose, a section
// header, anything with digits or markup.
const isBodyCell = (raw: string): boolean => {
    const s = raw.replace(/\s+/g, '');
    return s.length > 4 ||
        /[0-9<>【】〔〕\[\](){}:~/*·◦●○◆▶►■□◈]/.test(raw) ||
        /협의|내용|안건|세부|계획|평가|사항|성취|출제|문항|기준|지도/.test(s);
};

/**
 * Group items on one page into visual rows (top → bottom), tolerant of the
 * letter-spaced, fragmented cells PDF.js emits for table headers ("참 석 자").
 */
function groupRows(items: PDFTextItem[], lineH: number): { y: number; cells: PDFTextItem[] }[] {
    const rows: { y: number; cells: PDFTextItem[] }[] = [];
    [...items]
        .sort((a, b) => (Math.abs(a.y - b.y) > lineH * 0.6 ? b.y - a.y : a.x - b.x))
        .forEach(item => {
            const row = rows.find(r => Math.abs(r.y - item.y) <= lineH * 0.7);
            if (row) {
                row.cells.push(item);
                row.y = (row.y * (row.cells.length - 1) + item.y) / row.cells.length;
            } else {
                rows.push({ y: item.y, cells: [item] });
            }
        });
    rows.forEach(r => r.cells.sort((a, b) => a.x - b.x));
    return rows;
}

/**
 * 회의록형 top block: collect names from the cells to the RIGHT of a "참석자"
 * label. Works row-by-row from the label row downward and stops the moment the
 * block ends — it never scans to the bottom of the page, and never reads the
 * body prose.
 */
function extractNamesFromParticipantBlock(items: PDFTextItem[]): string[] {
    if (items.length === 0) return [];

    // The attendee block is always on the first page that has text.
    const firstPage = Math.min(...items.map(i => i.page));
    const pageItems = items.filter(i => i.page === firstPage);

    const heights = pageItems.map(i => i.height).filter(h => h > 0).sort((a, b) => a - b);
    const lineH = heights.length ? heights[Math.floor(heights.length / 2)] : 12;

    const rows = groupRows(pageItems, lineH);

    // Find the row that carries a participant label, allowing it to be split
    // across up to 4 leading fragments ("참" "석" "자").
    let labelRowIdx = -1;
    let labelEndX = -Infinity;
    for (let idx = 0; idx < rows.length; idx++) {
        const cells = rows[idx].cells;
        let acc = '';
        for (let k = 0; k < Math.min(4, cells.length); k++) {
            acc += cells[k].str.replace(/\s+/g, '');
            if (PARTICIPANT_LABELS.has(acc)) {
                labelRowIdx = idx;
                labelEndX = cells[k].x + (cells[k].width || 0);
                break;
            }
            if (acc.length >= 5) break; // not a label
        }
        if (labelRowIdx >= 0) break;
    }
    if (labelRowIdx < 0) return [];
    const labelY = rows[labelRowIdx].y;

    // Pull the clean 2–4 char names from the cells to the right of the label on
    // one row. Returns null if the row is body prose / a section header.
    const rowNames = (idx: number): string[] | null => {
        const rightCells = rows[idx].cells.filter(c => c.x > labelEndX - 2);
        if (rightCells.length === 0) return [];
        if (rightCells.some(c => isBodyCell(c.str))) return null;
        const out: string[] = [];
        rightCells.forEach(c => {
            const s = c.str.replace(/\s+/g, '');
            if (s.length >= 2 && s.length <= 4 && !BLOCK_NOISE.has(s)) {
                extractNamesFromRawString(c.str).forEach(n => out.push(n));
            }
        });
        return out;
    };

    const names: string[] = [];

    // The "참석자" cell is usually a merged cell centred over 2+ attendee rows,
    // so names can sit a row or two ABOVE the label baseline too. Walk up first
    // (stop at the first non-name / far row — e.g. the 일시·장소 header row).
    const above: string[] = [];
    for (let idx = labelRowIdx - 1; idx >= 0 && labelRowIdx - idx <= 2; idx--) {
        if (labelY - rows[idx].y > lineH * 3.2) break; // too far up — different block
        const got = rowNames(idx);
        if (!got || got.length === 0) break;
        above.unshift(...got);
    }
    names.push(...above);

    // Label row, then down — stop at the first body row once we have names.
    for (let idx = labelRowIdx; idx < rows.length && idx <= labelRowIdx + 5; idx++) {
        const got = rowNames(idx);
        if (got === null) {
            if (names.length > 0) break;
            continue;
        }
        names.push(...got);
    }

    return names;
}

export function extractNamesFromStructuredData(items: PDFTextItem[], mode: ParseMode = 'auto'): string[] {
    const potentialNames = new Set<string>();
    const resolvedMode = mode === 'auto' ? detectDocumentType(items) : mode;

    // 0. Primary Strategy: Signature-Adjacency.
    // For each signature cell, take the nearest text cell to its left on the
    // same row and treat that as the participant's name. This ties detection
    // directly to the signature grid and ignores body text entirely.
    // Skipped in roster mode (no signature column to key off).
    const signItems = resolvedMode === 'roster'
        ? []
        : items.filter(item => SIGN_CELL_MARKERS.has(item.str.replace(/\s+/g, '')));
    signItems.forEach(sign => {
        const leftCell = items
            .filter(item =>
                item.page === sign.page &&
                Math.abs(item.y - sign.y) < 8 &&           // same row
                item.x < sign.x &&                         // to the left
                (sign.x - item.x) < 120 &&                 // within one cell
                !SIGN_CELL_MARKERS.has(item.str.replace(/\s+/g, ''))
            )
            .sort((a, b) => b.x - a.x)[0];                 // closest to the signature

        if (leftCell) {
            const clean = leftCell.str.replace(/\s+/g, '');
            if (clean.length >= 2 && clean.length <= 4) {
                extractNamesFromRawString(leftCell.str).forEach(n => potentialNames.add(n));
            }
        }
    });

    // 0.5 회의록형 top block: if signature-adjacency found nothing, try the
    // "참석자" label block at the top of the page. This must run before the
    // header-anchor column scan and the global grid scan so meeting minutes
    // never get their body prose scraped.
    if (resolvedMode !== 'roster' && potentialNames.size === 0) {
        extractNamesFromParticipantBlock(items).forEach(n => potentialNames.add(n));
    }

    // 1. Find ALL Anchors (headers like 교사명, 성명, etc.)
    const anchors = items.filter(item =>
        item.str === "교사명" ||
        item.str === "성명" ||
        item.str === "성 명" ||
        item.str === "참석자" ||
        item.str === "명단" ||
        item.str === "교직원"
    );

    // [New] Sort anchors by page then by X coordinate (Left to Right)
    anchors.sort((a, b) => {
        if (a.page !== b.page) return a.page - b.page;
        return a.x - b.x;
    });

    // Only fall back to header-anchor column scanning if signature-adjacency
    // found nothing usable. Skipped for roster mode, which uses the global grid
    // scan below (the column-anchor scan only aligns to 교사명 columns and drops
    // other columns such as 행정실).
    if (resolvedMode !== 'roster' && potentialNames.size === 0 && anchors.length > 0) {
        anchors.forEach(anchor => {
            // Find items below this specific anchor (same column)
            // Look for items with similar X coordinate (+/- 60px) and below it (Y increases upward in some systems, but pdf.js usually has Y increasing UP)
            // In extractStructuredTextFromPDF, we use ty as y. Standard PDF coordinate: 0,0 is bottom-left. 
            // So "below" means item.y < anchor.y
            const columnItems = items.filter(item =>
                item.page === anchor.page &&
                item.y < anchor.y && // Below anchor
                (anchor.y - item.y) < 600 && // Within reasonable vertical distance
                Math.abs(item.x - anchor.x) < 60 // Same column alignment
            );

            // [New] Sort items within the column by Y coordinate descending (Top to Bottom)
            columnItems.sort((a, b) => b.y - a.y);

            // [New] Use for...of to allow breaking (Stop scanning when table ends)
            for (const item of columnItems) {
                const s = item.str.replace(/\s+/g, '');
                // Stop triggers: Section headers or long sentences indicating body text
                if (s.includes("상정") || s.includes("안건") || s.includes("결정") || s.includes("202") || s.length > 8) {
                    break;
                }

                // Only extract if the string is short (likely a name, not a sentence)
                if (item.str.length >= 2 && item.str.length <= 4) {
                    const names = extractNamesFromRawString(item.str);
                    names.forEach(n => potentialNames.add(n));
                }
            }
        });
    }

    // 2. Global grid scan. In roster mode this is the PRIMARY strategy (every
    // short Korean token in the grid is a name, across all columns/pages). In
    // signature mode it is only a last-resort fallback when nothing else was
    // found, since scanning every short word grabs body text.
    if (resolvedMode === 'roster' || potentialNames.size === 0) {
        // [New] Sort items globally for fallback (Top-down, then Left-right)
        let sortedItems = [...items].sort((a, b) => {
            if (a.page !== b.page) return a.page - b.page;
            if (Math.abs(a.y - b.y) > 10) return b.y - a.y;
            return a.x - b.x;
        });

        // 명렬형: 왼쪽 열부터 위→아래 순서로 읽는다 (페이지별로 x 중심이 가까운 것끼리 한 열)
        if (resolvedMode === 'roster') {
            const colOf = new Map<PDFTextItem, number>();
            const pages = Array.from(new Set(items.map(i => i.page))).sort((a, b) => a - b);
            pages.forEach(pg => {
                const pi = items.filter(i => i.page === pg)
                    .sort((a, b) => (a.x + (a.width || 0) / 2) - (b.x + (b.width || 0) / 2));
                let col = 0, prev = -Infinity;
                pi.forEach(it => {
                    const cx = it.x + (it.width || 0) / 2;
                    if (prev !== -Infinity && cx - prev > 25) col++;
                    prev = cx;
                    colOf.set(it, col);
                });
            });
            sortedItems = [...items].sort((a, b) => {
                if (a.page !== b.page) return a.page - b.page;
                const ca = colOf.get(a) ?? 0, cb = colOf.get(b) ?? 0;
                if (ca !== cb) return ca - cb;
                return b.y - a.y;
            });
        }

        // 표 머리글(교사명/성명…) 위쪽은 문서 제목이므로 이름으로 읽지 않는다
        // (예: "원클래스 사용자(교사) 자문 및 검증 활동 확인서"의 단어들이 참석자로 잡히는 문제)
        const headerYByPage = new Map<number, number>();
        anchors.forEach(a => headerYByPage.set(a.page, Math.max(headerYByPage.get(a.page) ?? -Infinity, a.y)));

        sortedItems.forEach(item => {
            const headerY = headerYByPage.get(item.page);
            if (headerY !== undefined && item.y > headerY + 2) return;
            if (item.str.length >= 2 && item.str.length <= 4) {
                const names = extractNamesFromRawString(item.str);
                names.forEach(n => potentialNames.add(n));
            }
        });
    }

    // Comprehensive Stopwords Filter for School/Official Documents
    const exactStopWords = new Set([
        "참석자", "참석", "회의록", "위원회", "페이지", "입니다", "합니다", "결재", "담당",
        "회의실", "위원", "위원장", "부위원장", "외부위원", "간사", "발언자", "불참자", "진행자", "기록자", "서기",
        "회장", "총무", "감사", "교장", "교감", "부장", "선생님", "교사",
        "학교", "학년", "번호", "날짜", "일시", "장소", "안건", "내용", "결과",
        "없음", "이상", "개회", "폐회", "동의", "재청", "가결", "부결",
        "전원", "찬성", "반대", "기권", "서명", "날인", "확인", "작성", "작성자",
        "법정위", "학운위", "교권보호", "선도위", "학폭위", "내용이", "기록되", "개조식", "서명본",
        "학년도", "교직원", "교사명", "학교장", "담당자", "비고", "연번", "행정실", "명렬", "명렬표", "고등학",
        "협의회", "협의", "학습", "도움", "닫기", "회의", "명단", "부서", "직급", "직책",
        "디지털", "선도학", "동의서", "법령", "학교명", "교육부", "교육청", "본인은", "해당사",
        "관련", "정보가", "법령", "동의서", "서명", "성명", "소속", "직위", "연락처",
        // User Reported Garbage
        "상정", "대기중", "대기", "하도록", "획이", "없는", "기자재를", "지난", "기자재는",
        "기자재", "진행하게", "혹시", "추가로", "모두", "없습니다", "참조해", "주시기",
        "결정사항", "모니터", "점검때", "지적", "바랍니다", "기존", "받은", "노후", "하는",
        "기자재가", "있는", "실습실에", "점이", "폐기를", "사용하지", "사용하던", "재구조화",
        "실습실이", "있나요", "폐기", "자세한", "같이", "결정함", "프로젝터", "케이블",
        "폐기에", "관한", "협의", "회의를", "않거나", "추후", "사용계", "내용연수",
        "인해", "이제", "내용은", "첨부된", "거치대"
    ]);

    const forbiddenSubstrings = [
        "취지와", "운용내", "이해하", "교원으", "자발적", "참여할",
        "동의합", "사업운", "필요한", "범위내", "소속부", "학번학", "연락처", "기본인", "사항사",
        "수업연", "활동내", "결과물", "정보가", "관련법", "개인정", "처리지", "따라수", "집이용",
        "학기말", "방학중", "학기중", "상정안", "결정사"
    ];

    return Array.from(potentialNames).filter(name => {
        const cleanName = name.replace(/\s+/g, '');
        if (exactStopWords.has(cleanName)) return false;
        if (cleanName.length < 2 || cleanName.length > 4) return false;

        // Use exact match for common words like "이상" to avoid filtering "이상수"
        // Only use substring check for very specific preamble noise bits
        for (const forbidden of forbiddenSubstrings) {
            if (cleanName.includes(forbidden)) return false;
        }
        if (cleanName.endsWith('실') || cleanName.endsWith('팀') || cleanName.endsWith('과')) return false;
        if (cleanName.endsWith('고') || cleanName.endsWith('중') || cleanName.endsWith('초')) return false;
        return true;
    });
}

function extractNamesFromRawString(text: string): string[] {
    const found = [];
    const nameRegex = /[가-힣]{2,4}/g;
    let match;
    while ((match = nameRegex.exec(text)) !== null) {
        const name = match[0];
        // Basic filtering to avoid common particles if needed
        found.push(name);
    }
    return found;
}

/**
 * 서명 칸이 문서 전체에 딱 하나뿐인 동의서형(예: "(피추천인성명)송유찬(서명)").
 * 서명 칸과 같은 줄에서 괄호 안 설명을 뺀 왼쪽 글자가 한글 이름(2~4자)이면 그 이름을 돌려준다. 아니면 null.
 */
export function extractSingleSigner(items: PDFTextItem[]): string | null {
    const norm = (s: string) => s.replace(/[^a-zA-Z0-9가-힣]/g, '');
    const markers = items.filter(i => SIGN_CELL_MARKERS.has(norm(i.str)) || SIGN_CELL_MARKERS.has(i.str.replace(/\s+/g, '')));
    if (markers.length !== 1) return null;
    const m = markers[0];
    const left = items
        .filter(i => i.page === m.page && Math.abs(i.y - m.y) <= 4 && i.x < m.x - 1)
        .sort((a, b) => a.x - b.x)
        .map(i => i.str.replace(/\s+/g, ''))
        .join('');
    const name = /([가-힣]{2,4})$/.exec(left.replace(/\([^)]*\)?/g, '').replace(/\(+$/, ''));
    if (!name || BLOCK_NOISE.has(name[1]) || /성명|서명|참석|귀하/.test(name[1])) return null;
    return name[1];
}