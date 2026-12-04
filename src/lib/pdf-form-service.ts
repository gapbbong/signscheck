import { db } from "./firebase";
import { collection, doc, getDoc, getDocs, query, where, updateDoc, writeBatch, serverTimestamp } from "firebase/firestore";
import { FormLayout, applyNudges, Nudge } from "./pdf-form-detect";

/**
 * PDF 서식형 저장 구조 (waiver-service와 같은 컬렉션/보안 규칙):
 *  - meetings/{formId}: formType='pdfform', formMode='common'|'each', pdfUrl(공통), formLayout(JSON)
 *  - requests/{id}: 학생 1명당 2건(role='student'|'guardian'), pairId, 학년/반/번호/이름
 *                   'each' 모드는 요청마다 pdfUrl, layout(JSON)을 따로 가진다.
 */
export interface PdfFormStudent {
    grade: number;
    classNo: number;
    number: number;
    name: string;
    pdfUrl?: string;
    layout?: FormLayout;
}

export async function createPdfFormBatch(opts: {
    hostUid: string;
    hostName: string;
    fileName: string;
    mode: 'common' | 'each';
    pdfUrl?: string;
    layout?: FormLayout;
    requireOrder: boolean;
    students: PdfFormStudent[];
}): Promise<string> {
    const { hostUid, hostName, fileName, mode, pdfUrl, layout, requireOrder, students } = opts;
    const meetingRef = doc(collection(db, "meetings"));
    const first = writeBatch(db);
    first.set(meetingRef, {
        hostUid,
        hostName,
        fileName: `${fileName} (${students.length}명)`,
        formType: 'pdfform',
        formMode: mode,
        pdfUrl: pdfUrl ?? "",
        formLayout: layout ? JSON.stringify(layout) : "",
        requireOrder,
        studentCount: students.length,
        attendees: "[]",
        createdAt: serverTimestamp(),
    });
    await first.commit();

    // 'each'는 요청마다 레이아웃 JSON이 붙으므로 50명(=100문서)씩 나눠 저장
    for (let i = 0; i < students.length; i += 50) {
        const batch = writeBatch(db);
        for (const s of students.slice(i, i + 50)) {
            const studentRef = doc(collection(db, "requests"));
            const guardianRef = doc(collection(db, "requests"));
            const base = {
                meetingId: meetingRef.id,
                hostUid,
                formType: 'pdfform',
                phone: "",
                status: 'pending',
                grade: s.grade,
                classNo: s.classNo,
                number: s.number,
                studentName: s.name,
                ...(s.pdfUrl ? { pdfUrl: s.pdfUrl } : {}),
                ...(s.layout ? { layout: JSON.stringify(s.layout) } : {}),
                createdAt: serverTimestamp(),
            };
            batch.set(studentRef, { ...base, role: 'student', name: s.name, pairId: guardianRef.id });
            batch.set(guardianRef, { ...base, role: 'guardian', name: `${s.name} 보호자`, pairId: studentRef.id });
        }
        await batch.commit();
    }
    return meetingRef.id;
}

export async function getPdfForm(formId: string): Promise<{ fileName: string; mode: 'common' | 'each'; requireOrder: boolean; layout: FormLayout | null } | null> {
    const snap = await getDoc(doc(db, "meetings", formId));
    if (!snap.exists() || snap.data().formType !== 'pdfform') return null;
    const d = snap.data();
    return {
        fileName: d.fileName,
        mode: d.formMode === 'each' ? 'each' : 'common',
        requireOrder: d.requireOrder !== false,
        layout: d.formLayout ? JSON.parse(d.formLayout) : null,
    };
}

/** 서명을 받은 뒤에도 위치·크기를 고칠 수 있도록, 미리보기에 쓸 문서 PDF와 현재 위치, 서명 견본을 읽는다 */
export async function getFormEditBase(formId: string): Promise<{
    mode: 'common' | 'each'; pdfUrl: string; layout: FormLayout; sampleSigs: { student?: string; guardian?: string };
} | null> {
    const mSnap = await getDoc(doc(db, "meetings", formId));
    if (!mSnap.exists() || mSnap.data().formType !== 'pdfform') return null;
    const m = mSnap.data();
    const mode = m.formMode === 'each' ? 'each' : 'common';
    const reqs = await getDocs(query(collection(db, "requests"), where("meetingId", "==", formId)));
    const sampleSigs: { student?: string; guardian?: string } = {};
    let pdfUrl: string = m.pdfUrl || '';
    let layoutJson: string = m.formLayout || '';
    reqs.forEach(d => {
        const r = d.data();
        if (r.status === 'signed' && r.signatureUrl && (r.role === 'student' || r.role === 'guardian') && !sampleSigs[r.role as 'student' | 'guardian']) {
            sampleSigs[r.role as 'student' | 'guardian'] = r.signatureUrl;
        }
        if (mode === 'each' && !layoutJson && r.layout) { layoutJson = r.layout; pdfUrl = r.pdfUrl || pdfUrl; }
    });
    if (!pdfUrl || !layoutJson) return null;
    return { mode, pdfUrl, layout: JSON.parse(layoutJson), sampleSigs };
}

/**
 * 조정한 위치·크기를 저장. 공통 서식은 서식 한 곳을 바꾸고, 학생별 서식은 모든 학생 문서에 같은 이동량을 적용한다.
 * 서명 이미지는 그대로이고 문서에 합성하는 위치만 바뀐다.
 */
export async function saveFormLayout(formId: string, mode: 'common' | 'each', baseLayout: FormLayout, nudges: Record<string, Nudge>): Promise<void> {
    if (mode === 'common') {
        await updateDoc(doc(db, "meetings", formId), { formLayout: JSON.stringify(applyNudges(baseLayout, nudges)) });
        return;
    }
    const reqs = await getDocs(query(collection(db, "requests"), where("meetingId", "==", formId)));
    const targets = reqs.docs.filter(d => d.data().layout);
    for (let i = 0; i < targets.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of targets.slice(i, i + 400)) {
            batch.update(d.ref, { layout: JSON.stringify(applyNudges(JSON.parse(d.data().layout), nudges)) });
        }
        await batch.commit();
    }
}
