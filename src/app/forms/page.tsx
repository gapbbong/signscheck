"use client";

import Spinner from '@/components/Spinner';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { getRecentWaiverForms, deleteForm, RecentForm } from '@/lib/waiver-service';
import { useNotification } from '@/lib/NotificationContext';
import { getProgressByMeeting, DocProgress } from '@/lib/progress-service';
import ProgressBar from '@/components/ProgressBar';

const cards = [
    { href: '/forms/waiver', icon: '📝', title: '성적 이의신청 포기원', desc: '내장 서식. 명단만 붙여넣으면 학생마다 이름·학년·반·번호가 들어간 문서가 만들어집니다.' },
    { href: '/forms/pdf?mode=common', icon: '📄', title: '한 장 PDF에 서명 받기', desc: '가정통신문 회신처럼 전체가 같은 문서. 학생·보호자 서명 칸과 참여/불참 칸을 자동으로 찾고, 학번·성명·날짜를 채워 줍니다.' },
    { href: '/forms/pdf?mode=each', icon: '📚', title: '학생별 PDF에 서명 받기', desc: '교외체험학습 결과보고서처럼 학생마다 다른 문서. 여러 PDF를 한꺼번에 올리면 문서 속 성명·학년반번호로 학생을 찾습니다.' },
];

export default function FormsHome() {
    const { user, loading } = useAuth();
    const { confirm, showToast } = useNotification();
    const [recent, setRecent] = useState<RecentForm[]>([]);
    const [progress, setProgress] = useState<Record<string, DocProgress>>({});

    useEffect(() => {
        if (!user) return;
        getRecentWaiverForms(user.uid).then(setRecent).catch(console.error);
        getProgressByMeeting(user.uid).then(setProgress).catch(console.error);
    }, [user]);

    const remove = async (e: React.MouseEvent, r: RecentForm) => {
        e.preventDefault();
        e.stopPropagation();
        const p = progress[r.id];
        const ok = await confirm(`"${r.fileName}" 서식을 삭제할까요?\n${p ? `서명 ${p.signed}건이 들어 있습니다. ` : ''}삭제하면 되돌릴 수 없고, 이미 보낸 서명 링크도 작동하지 않습니다.`);
        if (!ok) return;
        try {
            const res = await deleteForm(r.id);
            setRecent(list => list.filter(x => x.id !== r.id));
            showToast(res.keptSigned > 0 ? `삭제했습니다. (서명 완료 ${res.keptSigned}건은 보안 규칙상 데이터가 남지만 화면에는 나오지 않습니다)` : '삭제했습니다.', 'success');
        } catch (err) {
            console.error(err);
            showToast('삭제하지 못했습니다. 다시 시도해 주세요.', 'error');
        }
    };

    if (loading) return <div style={{ padding: '2rem', color: '#ffffff' }}><Spinner label="불러오는 중..." /></div>;
    return (
        <div style={{ minHeight: '100vh', color: '#ffffff', background: '#0f172a' }}>
            <header style={{ padding: '0.8rem 1.5rem', borderBottom: '1px solid #334155', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <Link href="/" style={{ color: '#dbeafe', textDecoration: 'none', fontSize: '1rem' }}>← SignsCheck</Link>
                <h1 style={{ fontSize: '1.25rem', margin: 0 }}>학생·보호자 서명</h1>
            </header>
            <main style={{ maxWidth: 1000, margin: '0 auto', padding: '1.25rem', display: 'grid', gap: '1.25rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: '1rem' }}>
                    {cards.map(c => (
                        <Link key={c.href} href={c.href} style={{ textDecoration: 'none', color: 'inherit', background: 'rgba(30,41,59,0.7)', border: '1px solid #334155', borderRadius: '0.9rem', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <span style={{ fontSize: '2.063rem' }}>{c.icon}</span>
                            <b>{c.title}</b>
                            <span style={{ fontSize: '1rem', color: '#ffffff', lineHeight: 1.6 }}>{c.desc}</span>
                        </Link>
                    ))}
                </div>
                {user && recent.length > 0 && (
                    <section style={{ background: 'rgba(30,41,59,0.7)', border: '1px solid #334155', borderRadius: '0.9rem', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        <b style={{ fontSize: '1rem' }}>이전에 만든 서식</b>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.8rem' }}>
                            {recent.map(r => (
                                <Link key={r.id} href={r.formType === 'waiver' ? `/forms/waiver?id=${r.id}` : `/forms/pdf?id=${r.id}`}
                                    style={{ color: '#ffffff', border: '1px solid #94a3b8', borderRadius: '0.7rem', padding: '0.9rem 1rem', textDecoration: 'none', display: 'block' }}>
                                    <div style={{ fontWeight: 700, fontSize: '1.188rem' }}>{r.fileName}</div>
                                    <div style={{ fontSize: '1rem' }}>{r.createdAt ? new Date(r.createdAt).toLocaleDateString('ko-KR') : ''}</div>
                                    <ProgressBar p={progress[r.id]} expectedPeople={r.studentCount} />
                                    <button onClick={e => remove(e, r)} title="이 서식 삭제" aria-label="이 서식 삭제"
                                        style={{ marginTop: '0.7rem', background: 'transparent', border: '1px solid #fca5a5', color: '#fee2e2', borderRadius: '0.5rem', padding: '0.3rem 0.6rem', cursor: 'pointer', fontSize: '1.1rem', display: 'block' }}>
                                        🗑️ 삭제
                                    </button>
                                </Link>
                            ))}
                        </div>
                    </section>
                )}
            </main>
        </div>
    );
}
