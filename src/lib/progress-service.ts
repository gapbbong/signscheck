import { db } from "./firebase";
import { collection, getDocs, query, where } from "firebase/firestore";

/**
 * 문서(회의)별 서명 진행 상황.
 *  - 일반 회의: 사람(전화번호 또는 이름) 1명 = 완료, 같은 사람의 문서가 여러 개여도 서명 한 건이면 완료
 *  - 서식형(학생+보호자): 학생과 보호자가 모두 서명해야 1명 완료
 */
export interface DocProgress {
    mode: 'person' | 'pair';
    people: number; // 전체 인원(학생 수 또는 서명자 수)
    done: number;   // 완료 인원
    signed: number; // 서명 완료 문서 수
    total: number;  // 전체 문서 수
}

export async function getProgressByMeeting(hostUid: string): Promise<Record<string, DocProgress>> {
    const snap = await getDocs(query(collection(db, "requests"), where("hostUid", "==", hostUid)));
    const groups = new Map<string, { pair: boolean; docs: number; signedDocs: number; keys: Map<string, { n: number; s: number }> }>();
    snap.forEach(d => {
        const r = d.data();
        const mid = r.meetingId as string;
        if (!mid) return;
        const g = groups.get(mid) ?? { pair: false, docs: 0, signedDocs: 0, keys: new Map() };
        const pair = r.role === 'student' || r.role === 'guardian';
        if (pair) g.pair = true;
        const key = pair ? `${r.grade}-${r.classNo}-${r.number}` : String((r.phone || '').replace(/\D/g, '') || r.name || d.id);
        const k = g.keys.get(key) ?? { n: 0, s: 0 };
        k.n += 1;
        g.docs += 1;
        if (r.status === 'signed') { k.s += 1; g.signedDocs += 1; }
        g.keys.set(key, k);
        groups.set(mid, g);
    });
    const out: Record<string, DocProgress> = {};
    groups.forEach((g, mid) => {
        let done = 0;
        g.keys.forEach(k => {
            // 서식형은 학생·보호자 둘 다 서명해야 완료, 일반 회의는 한 건이면 완료
            if (g.pair ? k.s >= 2 : k.s >= 1) done += 1;
        });
        out[mid] = {
            mode: g.pair ? 'pair' : 'person',
            people: g.keys.size,
            done,
            signed: g.pair ? g.signedDocs : done,
            total: g.pair ? g.docs : g.keys.size,
        };
    });
    return out;
}
