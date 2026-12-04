"use client";

import { useState } from 'react';
import { DocKind, DOC_KIND_INFO } from '@/lib/doc-kind';

const ORDER: DocKind[] = ['roster', 'meeting', 'single', 'form', 'form-choice'];

/** 자동 판별한 문서 유형을 보여 주고, 맞으면 그대로 진행 / 다르면 골라서 진행 */
export default function DocKindModal({ fileName, detected, onDone }: { fileName: string; detected: DocKind; onDone: (k: DocKind | null) => void }) {
    const [picked, setPicked] = useState<DocKind>(detected);
    return (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.7)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
            <style>{`@keyframes kind-pulse { 0%, 100% { opacity: 1; box-shadow: 0 0 0 3px rgba(59,130,246,0.7); } 50% { opacity: 0.3; box-shadow: 0 0 0 0 rgba(59,130,246,0); } } .kind-pulse { animation: kind-pulse 0.9s steps(1, end) infinite; }`}</style>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: '1rem', padding: '1.4rem', width: 'min(460px, 94vw)', color: '#e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                <div>
                    <b style={{ fontSize: '1.15rem' }}>문서 유형을 확인해 주세요</b>
                    <div style={{ fontSize: '0.8125rem', color: '#94a3b8', marginTop: '0.25rem', wordBreak: 'break-all' }}>{fileName}</div>
                </div>
                <div style={{ fontSize: '0.9rem', color: '#93c5fd' }}>자동 판별: <b>{DOC_KIND_INFO[detected].label}</b> · 맞으면 그대로 진행하고, 다르면 바꿔 주세요.</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {ORDER.map(k => (
                        <button key={k} onClick={() => setPicked(k)} style={{
                            textAlign: 'left', padding: '0.6rem 0.8rem', borderRadius: '0.6rem', cursor: 'pointer',
                            border: picked === k ? '2px solid #3b82f6' : '1px solid #475569',
                            background: picked === k ? 'rgba(59,130,246,0.2)' : 'transparent', color: '#e2e8f0',
                        }}>
                            <div style={{ fontWeight: 700, fontSize: '1rem' }}>{picked === k ? '● ' : '○ '}{DOC_KIND_INFO[k].label}{k === detected ? ' (자동)' : ''}</div>
                            <div style={{ fontSize: '0.8125rem', color: '#94a3b8' }}>{DOC_KIND_INFO[k].hint}</div>
                        </button>
                    ))}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button onClick={() => onDone(null)} style={{ flex: 1, padding: '0.7rem', background: 'transparent', color: '#cbd5e1', border: '1px solid #475569', borderRadius: '0.6rem', cursor: 'pointer' }}>취소</button>
                    <button className="kind-pulse" onClick={() => onDone(picked)} style={{ flex: 2, padding: '0.7rem', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: '0.6rem', fontWeight: 700, cursor: 'pointer' }}>
                        {picked === detected ? '맞아요, 그대로 진행' : '이 유형으로 진행'}
                    </button>
                </div>
            </div>
        </div>
    );
}
