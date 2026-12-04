"use client";

import Spinner from '@/components/Spinner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useNotification } from '@/lib/NotificationContext';
import SignaturePad from '@/components/SignaturePad';
import { FormLayout } from '@/lib/pdf-form-detect';
import { canvasToPdfBlob, composePage, monthDayKST, renderFirstPage, studentNoText } from '@/lib/pdf-form-compose';
import { ROLE_LABEL, WaiverRole, isRole } from '@/lib/waiver-form';

interface Side { status: string; signatureUrl: string | null; choice: string | null; signedAt: Date | null; signerName: string | null; }
interface Loaded {
    role: WaiverRole;
    studentName: string;
    grade: number; classNo: number; number: number;
    title: string;
    pdfUrl: string;
    layout: FormLayout;
    requireOrder: boolean;
    own: Side;
    pair: Side | null;
}

const page: React.CSSProperties = { minHeight: '100vh', background: '#f8fafc', color: '#0f172a', display: 'flex', flexDirection: 'column' };
const side = (d: Record<string, unknown> | undefined): Side => ({
    status: (d?.status as string) ?? 'pending',
    signatureUrl: (d?.signatureUrl as string) ?? null,
    choice: (d?.choice as string) ?? null,
    signedAt: (d?.signedAt as { toDate?: () => Date } | undefined)?.toDate?.() ?? null,
    signerName: (d?.signerName as string) ?? null,
});

export default function PdfSignPage() {
    const id = (useParams()?.id as string) || '';
    const { showToast } = useNotification();

    const [loading, setLoading] = useState(true);
    const [data, setData] = useState<Loaded | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [baseReady, setBaseReady] = useState(false);
    const [renderError, setRenderError] = useState(false);

    const [showPad, setShowPad] = useState(false);
    const [sig, setSig] = useState<string | null>(null);
    const [choice, setChoice] = useState<string | null>(null);
    const [typedName, setTypedName] = useState('');
    const [editing, setEditing] = useState(false); // 이미 제출한 서명을 고치는 중
    const [dismissedConflict, setDismissedConflict] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const baseRef = useRef<HTMLCanvasElement | null>(null);
    const viewRef = useRef<HTMLCanvasElement>(null);

    const load = useCallback(async () => {
        try {
            const reqSnap = await getDoc(doc(db, 'requests', id));
            const r = reqSnap.data();
            if (!r || r.formType !== 'pdfform' || !isRole(r.role)) { setError('요청을 찾을 수 없습니다. 링크를 다시 확인해 주세요.'); return; }
            const mSnap = await getDoc(doc(db, 'meetings', r.meetingId));
            const m = mSnap.data();
            if (!m) { setError('서식 정보를 찾을 수 없습니다.'); return; }
            const pdfUrl: string = r.pdfUrl || m.pdfUrl;
            const layoutJson: string = r.layout || m.formLayout;
            if (!pdfUrl || !layoutJson) { setError('문서 정보가 올바르지 않습니다.'); return; }
            const pair = r.pairId ? (await getDoc(doc(db, 'requests', r.pairId))).data() : undefined;
            setData({
                role: r.role, studentName: r.studentName, grade: r.grade, classNo: r.classNo, number: r.number,
                title: String(m.fileName ?? '서식').replace(/\s*\(\d+명\)$/, ''),
                pdfUrl, layout: JSON.parse(layoutJson), requireOrder: m.requireOrder !== false,
                own: side(r), pair: pair ? side(pair) : null,
            });
        } catch (e) {
            console.error(e);
            setError('문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        } finally { setLoading(false); }
    }, [id]);

    useEffect(() => { if (id) load(); }, [id, load]);

    // 문서 첫 페이지 그리기 (프록시 경유: 기존 서명 화면과 같은 방식)
    const pdfUrl = data?.pdfUrl;
    useEffect(() => {
        if (!pdfUrl) return;
        let cancelled = false;
        renderFirstPage(`/api/proxy-pdf?url=${encodeURIComponent(pdfUrl)}`, 1200)
            .then(r => { if (cancelled) return; baseRef.current = r.canvas; setBaseReady(true); })
            .catch(e => { console.error(e); if (!cancelled) setRenderError(true); });
        return () => { cancelled = true; };
    }, [pdfUrl]);

    // 화면에 보이는 값 계산
    const view = (() => {
        if (!data) return null;
        const { role, own, pair } = data;
        const student = role === 'student' ? own : pair;
        const guardian = role === 'guardian' ? own : pair;
        const submitted = own.status === 'signed';
        const signed = submitted && !editing; // 고치는 중에는 서명 전 화면처럼 보여 준다
        const waiting = false; // 서명 순서 제한 없음 (학생/보호자 누구든 먼저 가능)
        const studentSig = role === 'student' ? (sig ?? own.signatureUrl) : student?.signatureUrl ?? null;
        const guardianSig = role === 'guardian' ? (sig ?? own.signatureUrl) : guardian?.signatureUrl ?? null;
        const studentName = role === 'student' ? (typedName.trim() || own.signerName) : student?.signerName ?? null;
        const guardianName = role === 'guardian' ? (typedName.trim() || own.signerName) : guardian?.signerName ?? null;
        // 학생·보호자 누구든 고른 값을 표시 (두 사람이 같을 때만 제출되므로 한 값으로 보인다)
        const shownChoice = choice ?? own.choice ?? pair?.choice ?? null;
        const when = student?.signedAt ?? new Date();
        const { month, day } = monthDayKST(when);
        return {
            signed, submitted, waiting, studentSig, guardianSig, shownChoice, studentName, guardianName,
            texts: { studentNo: studentNoText(data.grade, data.classNo, data.number), name: data.studentName, month, day },
        };
    })();

    useEffect(() => {
        if (!data || !view || !baseReady || !baseRef.current || !viewRef.current) return;
        composePage(viewRef.current, baseRef.current, data.layout, {
            studentSig: view.studentSig, guardianSig: view.guardianSig, studentSignerName: view.studentName, guardianSignerName: view.guardianName, choice: view.shownChoice, texts: view.texts,
            highlight: view.signed || view.waiting ? null : data.role,
        }).catch(console.error);
    });

    if (loading) return <div style={{ ...page, alignItems: 'center', justifyContent: 'center' }}><Spinner label="불러오는 중..." /></div>;
    if (error || !data || !view) return <div style={{ ...page, alignItems: 'center', justifyContent: 'center', padding: '2rem', textAlign: 'center' }}>{error ?? '요청을 찾을 수 없습니다.'}</div>;

    const { role, layout } = data;
    const hasChoice = layout.fields.some(f => f.kind === 'choice');
    const myChoice = choice ?? (editing ? data.own.choice : null);
    const pairChoice = data.pair?.status === 'signed' ? data.pair.choice : null;
    const otherLabel = role === 'student' ? '보호자' : '학생';
    // 학생과 보호자의 참여/불참이 다르면 제출할 수 없다
    const conflict = hasChoice && !!myChoice && !!pairChoice && myChoice !== pairChoice;
    const conflictKey = `${myChoice}|${pairChoice}`;
    const hasSig = !!sig || (editing && !!data.own.signatureUrl);
    const canSubmit = hasSig && typedName.trim().length >= 2 && (!hasChoice || !!myChoice) && !conflict && !submitting;

    const submit = async () => {
        const finalSig = sig ?? (editing ? data.own.signatureUrl : null);
        if (!finalSig || !canSubmit) return;
        setSubmitting(true);
        try {
            try { localStorage.setItem('lastSignature', finalSig); } catch { /* 저장소 사용 불가 */ }
            await updateDoc(doc(db, 'requests', id), {
                status: 'signed',
                signedAt: serverTimestamp(),
                signatureUrl: finalSig,
                signerName: typedName.trim(),
                ...(hasChoice ? { choice: myChoice } : {}),
                ...(editing ? { editedAt: serverTimestamp() } : {}),
                deviceInfo: navigator.userAgent,
                userAgent: navigator.userAgent,
            });
            setShowPad(false);
            setEditing(false);
            setSig(null);
            setChoice(null);
            await load();
        } catch (e) {
            console.error(e);
            showToast('서명 제출에 실패했습니다. 다시 시도해 주세요.', 'error');
        } finally { setSubmitting(false); }
    };

    const startEdit = () => {
        setEditing(true);
        setTypedName(data.own.signerName ?? '');
        setChoice(data.own.choice);
        setSig(null);
        setShowPad(true);
    };
    const cancelEdit = () => { setEditing(false); setShowPad(false); setSig(null); setChoice(null); };

    const download = async () => {
        if (!viewRef.current || !baseRef.current || !view) return;
        // 화면에는 잘 보이는 색으로 보여주고, 저장하는 PDF에만 펜 종류가 무작위인 서명을 넣는다
        const out = document.createElement('canvas');
        await composePage(out, baseRef.current, layout, {
            studentSig: view.studentSig, guardianSig: view.guardianSig, studentSignerName: view.studentName, guardianSignerName: view.guardianName, choice: view.shownChoice, texts: view.texts,
            highlight: null, naturalInk: true,
        });
        const blob = await canvasToPdfBlob(out, layout.pageWidth, layout.pageHeight);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${data.title}_${data.studentName}.pdf`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <div style={page}>
            <header style={{ padding: '1.1rem', background: '#fff', borderBottom: '1px solid #e2e8f0', textAlign: 'center' }}>
                <h1 style={{ fontSize: '1.188rem', margin: 0, color: '#1d4ed8' }}>
                    {data.studentName} 학생 · {data.title} · {ROLE_LABEL[role]} 서명
                </h1>
            </header>

            <main style={{ flex: 1, padding: '1rem', maxWidth: 820, margin: '0 auto', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {view.signed && (
                    <div style={{ background: '#ecfdf5', border: '1px solid #10b981', borderRadius: '0.9rem', padding: '1.1rem', textAlign: 'center' }}>
                        <div style={{ fontSize: '2.063rem' }}>✅</div>
                        <b style={{ color: '#064e3b' }}>{ROLE_LABEL[role]} 서명이 제출되었습니다.</b>
                        <div style={{ fontSize: '1rem', color: '#064e3b', marginTop: '0.3rem' }}>
                            {role === 'student' ? '이제 보호자님께 보호자용 링크를 전달해 주세요.' : '아래에서 서명 위치를 확인하고 창을 닫아 주세요.'}
                        </div>
                        <button onClick={download} style={{ marginTop: '0.6rem', padding: '0.5rem 0.9rem', borderRadius: '0.5rem', border: '1px solid #10b981', background: '#fff', color: '#064e3b', fontWeight: 700, cursor: 'pointer' }}>
                            ⬇ 서명된 PDF 저장
                        </button>
                        <div style={{ marginTop: '0.9rem', paddingTop: '0.8rem', borderTop: '1px solid #a7f3d0' }}>
                            <div style={{ fontWeight: 700, color: '#064e3b' }}>이미 제출을 완료하셨습니다. 내용을 수정하시겠습니까?</div>
                            <div style={{ fontSize: '1rem', color: '#064e3b', marginTop: '0.2rem' }}>이름, 참여/불참, 서명을 다시 고쳐서 제출할 수 있습니다.</div>
                            <button onClick={startEdit} style={{ marginTop: '0.5rem', padding: '0.6rem 1.1rem', borderRadius: '0.5rem', border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: '1rem', cursor: 'pointer' }}>✏️ 수정하기</button>
                        </div>
                    </div>
                )}
                {view.waiting && (
                    <div style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: '0.9rem', padding: '1rem', color: '#78350f', textAlign: 'center' }}>
                        학생이 아직 서명하지 않았습니다. 학생 서명이 끝나면 보호자 서명을 할 수 있습니다.
                        <div><button onClick={load} style={{ marginTop: '0.5rem', padding: '0.4rem 0.8rem', borderRadius: '0.5rem', border: '1px solid #f59e0b', background: '#fff', cursor: 'pointer' }}>↻ 다시 확인</button></div>
                    </div>
                )}
                {!view.signed && !view.waiting && (
                    <div style={{ fontSize: '1rem', color: '#0f172a', textAlign: 'center' }}>
                        내용을 읽고, 초록 점선 칸({ROLE_LABEL[role]} 서명란)에 이름(키보드 입력)과 서명이 들어갑니다.{hasChoice ? ' 참여 여부도 선택해 주세요.' : ''}
                    </div>
                )}

                <div style={{ background: '#fff', borderRadius: '0.5rem', boxShadow: '0 1px 4px rgba(0,0,0,0.15)', minHeight: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {renderError ? <div style={{ padding: '2rem', color: '#7f1d1d' }}>문서를 불러오지 못했습니다. 새로고침해 주세요.</div>
                        : !baseReady ? <div style={{ padding: '2rem', color: '#0f172a' }}><Spinner label="문서를 불러오고 있습니다..." /></div> : null}
                    <canvas ref={viewRef} style={{ width: '100%', height: 'auto', display: baseReady ? 'block' : 'none', borderRadius: '0.5rem' }} />
                </div>
            </main>

            {!view.signed && !view.waiting && (
                <footer style={{ position: 'sticky', bottom: 0, padding: '1rem', background: '#fff', borderTop: '1px solid #e2e8f0' }}>
                    <button onClick={() => setShowPad(true)} disabled={!baseReady} style={{ display: 'block', width: '100%', maxWidth: 820, margin: '0 auto', padding: '1rem', background: baseReady ? '#1d4ed8' : '#475569', color: '#fff', border: 'none', borderRadius: '0.75rem', fontSize: '1.188rem', fontWeight: 700, cursor: baseReady ? 'pointer' : 'not-allowed' }}>
                        ✔ 내용을 확인했습니다 · 서명하기
                    </button>
                </footer>
            )}

            {conflict && dismissedConflict !== conflictKey && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.75)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div role="alertdialog" style={{ background: '#fff', borderRadius: '1rem', padding: '1.4rem', width: 'min(460px, 94vw)', display: 'flex', flexDirection: 'column', gap: '0.8rem', border: '3px solid #b91c1c' }}>
                        <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#7f1d1d' }}>⚠️ 학생과 보호자의 선택이 다릅니다</div>
                        <div style={{ fontSize: '1.1rem', color: '#0f172a', lineHeight: 1.6 }}>
                            {otherLabel}: <b>{pairChoice}</b> / {ROLE_LABEL[role]}: <b>{myChoice}</b><br />
                            참여 여부가 같아야 제출할 수 있습니다. 가정에서 한 번 더 상의하신 뒤 같은 선택으로 맞춰 주세요.
                        </div>
                        <button onClick={() => setDismissedConflict(conflictKey)} style={{ padding: '0.85rem', borderRadius: '0.6rem', border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: '1.1rem', cursor: 'pointer' }}>확인 (선택 다시 하기)</button>
                    </div>
                </div>
            )}

            {showPad && !view.signed && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => (editing ? cancelEdit() : setShowPad(false))}>
                    <div style={{ background: '#fff', borderRadius: '1rem', padding: '1.25rem', width: 'min(520px, 94vw)', display: 'flex', flexDirection: 'column', gap: '0.9rem' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <h3 style={{ margin: 0, color: '#1e3a8a' }}>{ROLE_LABEL[role]} 서명{editing ? ' 수정' : ''}</h3>
                            <button onClick={() => (editing ? cancelEdit() : setShowPad(false))} aria-label="닫기" style={{ background: 'none', border: 'none', fontSize: '1.625rem', color: '#0f172a', cursor: 'pointer' }}>×</button>
                        </div>
                        {hasChoice && (
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                {['참여', '불참'].map(o => (
                                    <button key={o} onClick={() => setChoice(o)} style={{ flex: 1, padding: '0.8rem', borderRadius: '0.6rem', fontWeight: 700, fontSize: '1.125rem', cursor: 'pointer',
                                        border: myChoice === o ? '2px solid #2563eb' : '1px solid #cbd5e1', background: myChoice === o ? '#eff6ff' : '#fff', color: myChoice === o ? '#1d4ed8' : '#0f172a' }}>
                                        {o}
                                    </button>
                                ))}
                            </div>
                        )}
                        <div>
                            <label style={{ display: 'block', fontSize: '1rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.3rem' }}>{ROLE_LABEL[role]} 이름 (키보드로 입력)</label>
                            <input value={typedName} onChange={e => setTypedName(e.target.value)} placeholder={role === 'student' ? '예: 홍길동' : '보호자 이름'} autoComplete="off" style={{ width: '100%', boxSizing: 'border-box', padding: '0.7rem', fontSize: '1.125rem', border: '1px solid #cbd5e1', borderRadius: '0.5rem' }} />
                        </div>
                        {/* 서명판 비율 = PDF의 서명 칸 비율 */}
                        <SignaturePad onChange={setSig} aspect={(() => {
                            const f = layout.fields.find(x => x.kind === 'sign' && x.role === role);
                            return f && f.kind === 'sign' && f.h > 0 ? f.w / f.h : 2.2;
                        })()} />
                        <button onClick={submit} disabled={!canSubmit} style={{ padding: '0.95rem', background: canSubmit ? '#1d4ed8' : '#475569', color: '#fff', border: 'none', borderRadius: '0.75rem', fontSize: '1.125rem', fontWeight: 700, cursor: canSubmit ? 'pointer' : 'not-allowed' }}>
                            {submitting ? <Spinner inline label="제출 중..." /> : conflict ? `${otherLabel}와 선택이 달라 제출할 수 없습니다` : typedName.trim().length < 2 ? '이름을 입력해 주세요' : hasChoice && !myChoice ? '참여 여부를 선택해 주세요' : !hasSig ? '서명해 주세요' : editing ? '수정 내용 제출하기' : '서명 제출하기'}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
