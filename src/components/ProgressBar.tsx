"use client";

import { DocProgress } from '@/lib/progress-service';

/** 문서 한 건의 서명 진행 상황: 막대 + "서명 n/m명 (xx%)" */
export default function ProgressBar({ p, expectedPeople }: { p?: DocProgress; expectedPeople?: number }) {
    if (!p) {
        return <div style={{ fontSize: '1rem', color: '#ffffff', marginTop: '0.4rem' }}>요청 전</div>;
    }
    const people = Math.max(p.people, expectedPeople ?? 0);
    const done = p.done;
    const pct = people > 0 ? Math.round((done / people) * 100) : 0;
    const finished = people > 0 && done >= people;
    const color = finished ? '#34d399' : pct >= 50 ? '#60a5fa' : '#fbbf24';
    return (
        <div style={{ marginTop: '0.45rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1rem', fontWeight: 700, color: '#ffffff', marginBottom: '0.25rem' }}>
                <span>{finished ? '✓ 모두 완료' : `${done} / ${people}명 완료`}</span>
                <span style={{ color }}>{pct}%</span>
            </div>
            <div style={{ height: 10, borderRadius: 6, background: '#334155', overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, height: '100%', background: color, transition: 'width 0.3s' }} />
            </div>
            {p.mode === 'pair' && (
                <div style={{ fontSize: '1rem', color: '#ffffff', marginTop: '0.25rem' }}>서명 {p.signed} / {p.total}건 (학생+보호자)</div>
            )}
        </div>
    );
}
