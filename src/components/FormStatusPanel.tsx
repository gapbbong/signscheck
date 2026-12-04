"use client";

import { useState } from 'react';
import { useNotification } from '@/lib/NotificationContext';
import { WaiverStudentRow } from '@/lib/waiver-service';
import { ROLE_LABEL, WaiverRole } from '@/lib/waiver-form';

const btnGhost: React.CSSProperties = { background: 'transparent', color: '#ffffff', border: '1px solid #94a3b8', borderRadius: '0.5rem', padding: '0.5rem 0.8rem', fontSize: '1rem', cursor: 'pointer', whiteSpace: 'nowrap' };

interface Props {
    formId: string;
    title: string;
    rows: WaiverStudentRow[];
    requireOrder: boolean;
    showChoice: boolean;
    onRefresh: () => void;
    onNew: () => void;
}

/** 학생·보호자 서명 현황 표 + 링크 복사/CSV (PDF 서식형 공용) */
export default function FormStatusPanel({ title: rawTitle, rows, requireOrder, showChoice, onRefresh, onNew }: Props) {
    const { showToast } = useNotification();
    // 학생에게 보내는 메시지이므로 확장자와 "(8명)" 같은 인원 표시는 뺀다 (CSV 파일명 등은 원래 이름 유지)
    const title = rawTitle.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/\s*\(\d+명\)\s*$/, '').trim();
    const [onlyPending, setOnlyPending] = useState(false);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    const copy = async (text: string, msg = '복사했습니다.') => {
        try { await navigator.clipboard.writeText(text); showToast(msg, 'success'); }
        catch { showToast('복사에 실패했습니다.', 'error'); }
    };
    const shown = onlyPending ? rows.filter(r => r.student?.status !== 'signed' || r.guardian?.status !== 'signed') : rows;
    const done = rows.filter(r => r.student?.status === 'signed' && r.guardian?.status === 'signed').length;
    const link = (id: string) => `${origin}/pdf-sign/${id}`;
    const lines = (role: WaiverRole) =>
        `${title}\n` + shown.map(r => { const q = r[role]; return q ? `${r.grade}-${r.classNo}-${r.number} ${r.name}\t${link(q.id)}` : ''; }).filter(Boolean).join('\n');
    // 학생 1명에게 보낼 안내문: 학생 링크 + 부모님(보호자) 링크를 한 묶음으로
    const pairText = (r: WaiverStudentRow) => [
        `[${title}] ${r.name} 학생 서명 요청`,
        r.student ? `■ 학생 서명: ${link(r.student.id)}` : '',
        r.guardian ? `■ 부모님(보호자) 서명: ${link(r.guardian.id)}` : '',
    ].filter(Boolean).join('\n');
    const allPairs = () => `${title}\n\n` + shown.map(pairText).join('\n\n');
    const badge = (s?: string) => <span style={{ fontSize: '1rem', fontWeight: 700, color: s === 'signed' ? '#34d399' : '#fbbf24' }}>{s === 'signed' ? '✓ 완료' : '· 대기'}</span>;

    const downloadCsv = () => {
        const head = '학년,반,번호,이름,학생서명,참여여부,학생링크,보호자서명,보호자링크';
        const body = rows.map(r => [r.grade, r.classNo, r.number, r.name,
            r.student?.status === 'signed' ? '완료' : '대기', r.student?.choice ?? '', r.student ? link(r.student.id) : '',
            r.guardian?.status === 'signed' ? '완료' : '대기', r.guardian ? link(r.guardian.id) : ''].join(','));
        const blob = new Blob(['﻿' + [head, ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${rawTitle}_링크_현황.csv`; a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <section style={{ background: 'rgba(30,41,59,0.7)', border: '1px solid #334155', borderRadius: '0.9rem', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
                <b style={{ fontSize: '1.313rem' }}>서명 현황 — 완료 {done} / {rows.length}명</b>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button style={btnGhost} onClick={onRefresh}>↻ 새로고침</button>
                    <label style={{ ...btnGhost, display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                        <input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} />미완료만
                    </label>
                    <button style={{ ...btnGhost, background: '#1d4ed8', borderColor: '#1d4ed8', fontWeight: 700 }} onClick={() => copy(allPairs(), `학생+부모님 링크를 ${shown.length}명 분 복사했습니다.`)}>학생+부모님 링크 한 번에 복사</button>
                    <button style={btnGhost} onClick={() => copy(lines('student'), '학생 링크를 복사했습니다.')}>학생 링크 전체 복사</button>
                    <button style={btnGhost} onClick={() => copy(lines('guardian'), '보호자 링크를 복사했습니다.')}>보호자 링크 전체 복사</button>
                    <button style={btnGhost} onClick={downloadCsv}>CSV 저장</button>
                    <button style={btnGhost} onClick={onNew}>새 서식 만들기</button>
                </div>
            </div>
            <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '1.125rem' }}>
                    <thead>
                        <tr style={{ color: '#ffffff', textAlign: 'left', borderBottom: '1px solid #334155' }}>
                            <th style={{ padding: '0.4rem' }}>학년-반-번호</th><th>이름</th><th>함께 보내기</th>
                            <th>{ROLE_LABEL.student}</th>{showChoice && <th>참여</th>}<th></th><th>{ROLE_LABEL.guardian}</th><th></th><th></th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map(r => (
                            <tr key={r.key} style={{ borderBottom: '1px solid #1e293b' }}>
                                <td style={{ padding: '0.4rem' }}>{r.grade}-{r.classNo}-{r.number}</td>
                                <td>{r.name}</td>
                                <td><button style={{ ...btnGhost, background: '#1d4ed8', borderColor: '#1d4ed8', fontWeight: 700 }} onClick={() => copy(pairText(r), `${r.name} 학생+부모님 링크를 복사했습니다.`)}>학생+부모님 복사</button></td>
                                <td>{badge(r.student?.status)}</td>
                                {showChoice && <td style={{ color: r.student?.choice === '불참' ? '#f87171' : '#cbd5e1' }}>{r.student?.choice ?? ''}</td>}
                                <td>{r.student && <button style={btnGhost} onClick={() => copy(`[${title}] ${r.name} 학생\n${link(r.student!.id)}`)}>링크</button>}</td>
                                <td>{badge(r.guardian?.status)}</td>
                                <td>{r.guardian && <button style={btnGhost} onClick={() => copy(`[${title}] ${r.name} 보호자\n${link(r.guardian!.id)}`)}>링크</button>}</td>
                                <td>{r.student && <a href={link(r.student.id)} target="_blank" rel="noopener noreferrer" style={{ color: '#dbeafe', fontSize: '1rem' }}>문서 확인·PDF 저장</a>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
