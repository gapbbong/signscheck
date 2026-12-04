"use client";

import Spinner from './Spinner';
import { useEffect, useState } from 'react';
import { useAuth } from "@/lib/auth-context";
import { useNotification } from "@/lib/NotificationContext";
import { getRecentMeetings, deleteMeeting, Meeting } from "@/lib/meeting-service";
import { getProgressByMeeting, DocProgress } from "@/lib/progress-service";
import ProgressBar from "@/components/ProgressBar";
import Link from 'next/link';
import { getRecentWaiverForms, deleteForm, RecentForm } from "@/lib/waiver-service";

interface Props {
    onSelectMeeting?: (meetingId: string, fileName: string) => void;
    currentMeetingId?: string | null;
}

export default function OverviewPanel({ onSelectMeeting, currentMeetingId }: Props) {
    const { user } = useAuth();
    const { confirm, showToast } = useNotification();
    const [meetings, setMeetings] = useState<Meeting[]>([]);
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState<Record<string, DocProgress>>({});
    const [forms, setForms] = useState<RecentForm[]>([]);

    const fetchHistory = async () => {
        if (!user) return;
        setLoading(true);
        const history = await getRecentMeetings(user.uid);
        setMeetings(history);
        setLoading(false);
        getProgressByMeeting(user.uid).then(setProgress).catch(console.error);
        getRecentWaiverForms(user.uid).then(setForms).catch(console.error);
    };

    useEffect(() => {
        if (user) {
            fetchHistory();
        }
    }, [user, currentMeetingId]);

    // [New] Keyboard Shortcuts for 1-9
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.altKey || e.metaKey) return;
            const tag = (e.target as HTMLElement).tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;

            // Use e.code to handle keyboard layout and IME (Korean/English) correctly
            const code = e.code;
            if (code.startsWith('Key')) {
                const charCode = code.charCodeAt(3); // Get char code of the letter after 'Key'
                if (charCode >= 65 && charCode <= 90) { // A-Z
                    const index = charCode - 65; // A=0, B=1...
                    const targetMeeting = meetings[index];
                    if (targetMeeting) {
                        onSelectMeeting?.(targetMeeting.id, targetMeeting.fileName);
                    }
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [meetings, onSelectMeeting]);

    const handleDelete = async (e: React.MouseEvent, meetingId: string) => {
        e.stopPropagation();
        const ok = await confirm("정말로 이 회의 기록을 삭제하시겠습니까?\n삭제하면 되돌릴 수 없습니다.");
        if (ok) {
            const { filesFailed } = await deleteMeeting(meetingId);
            if (filesFailed > 0) showToast(`회의는 삭제했지만 저장된 파일 ${filesFailed}개는 지우지 못했습니다.`, 'error');
            fetchHistory(); // Refresh list
        }
    };

    const handleDeleteForm = async (e: React.MouseEvent, f: RecentForm) => {
        e.preventDefault();
        e.stopPropagation();
        const ok = await confirm(`"${f.fileName}" 서식을 삭제할까요?\n삭제하면 되돌릴 수 없고, 이미 보낸 서명 링크도 작동하지 않습니다.`);
        if (!ok) return;
        try {
            await deleteForm(f.id);
            setForms(list => list.filter(x => x.id !== f.id));
        } catch (err) {
            console.error(err);
            showToast('삭제하지 못했습니다. 다시 시도해 주세요.', 'error');
        }
    };

    // Helper to format date
    const formatDate = (timestamp: any) => {
        if (!timestamp) return '';
        const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
        return new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
    };

    // 회의와 서식을 한 목록에 날짜순(최근 것이 맨 위)으로 보여 준다
    const toMs = (t: any) => (!t ? 0 : t.toMillis ? t.toMillis() : typeof t === 'number' ? t : new Date(t).getTime() || 0);
    const merged: ({ t: 'm'; m: Meeting; time: number } | { t: 'f'; f: RecentForm; time: number })[] = [
        ...meetings.map(m => ({ t: 'm' as const, m, time: toMs(m.createdAt) })),
        ...forms.map(f => ({ t: 'f' as const, f, time: toMs(f.createdAt) })),
    ].sort((a, b) => b.time - a.time);

    return (
        <section className="glass-panel" style={{ height: 'auto', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <style jsx>{`
                /* Custom Scrollbar */
                .custom-scroll::-webkit-scrollbar {
                    width: 6px;
                }
                .custom-scroll::-webkit-scrollbar-track {
                    background: rgba(15, 23, 42, 0.3);
                }
                .custom-scroll::-webkit-scrollbar-thumb {
                    background: #475569;
                    border-radius: 4px;
                }
                .custom-scroll::-webkit-scrollbar-thumb:hover {
                    background: #64748b;
                }
                /* Delete Button Styles */
                .meeting-item .delete-btn {
                    opacity: 0.3;
                    transition: opacity 0.2s, background-color 0.2s;
                }
                .meeting-item:hover .delete-btn {
                    opacity: 1;
                }
                .delete-btn:hover {
                    background-color: rgba(239, 68, 68, 0.1) !important;
                    border-radius: 50%;
                }
            `}</style>

            <div style={{ padding: '1.5rem', borderBottom: '1px solid hsla(var(--glass-border) / 0.5)' }}>
                <h2 style={{ fontSize: '1.375rem', fontWeight: 600, color: '#f8fafc' }}>최근 회의</h2>
                <p style={{ fontSize: '1rem', color: '#94a3b8' }}>History & Sessions</p>
            </div>

            <div style={{ padding: '1rem' }}>
                {loading ? (
                    <div style={{ textAlign: 'center', color: '#64748b', marginTop: '1rem' }}><Spinner label="불러오는 중..." /></div>
                ) : (
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                        {merged.map(item => {
                            if (item.t === 'f') {
                                const f = item.f;
                                return (
                                    <li key={`form-${f.id}`} style={{ marginBottom: '0.8rem' }}>
                                        <Link href={f.formType === 'waiver' ? `/forms/waiver?id=${f.id}` : `/forms/pdf?id=${f.id}`}
                                            style={{ display: 'block', textDecoration: 'none', color: '#ffffff', padding: '1rem', borderRadius: '0.5rem', background: 'rgba(30,41,59,0.5)', border: '1px solid #334155' }}>
                                            <div style={{ fontSize: '0.9rem', color: '#bfdbfe', marginBottom: '0.2rem' }}>학생·보호자 서명 서식</div>
                                            <div style={{ fontWeight: 600 }}>{f.fileName}</div>
                                            <div style={{ fontSize: '0.95rem' }}>{formatDate(f.createdAt)}</div>
                                            <ProgressBar p={progress[f.id]} expectedPeople={f.studentCount} />
                                            <button onClick={e => handleDeleteForm(e, f)} title="이 서식 삭제" aria-label="이 서식 삭제"
                                                style={{ marginTop: '0.6rem', background: 'transparent', border: '1px solid #fca5a5', color: '#fee2e2', borderRadius: '0.5rem', padding: '0.25rem 0.55rem', cursor: 'pointer', fontSize: '1.1rem' }}>🗑️ 삭제</button>
                                        </Link>
                                    </li>
                                );
                            }
                            const meeting = item.m;
                            const index = meetings.indexOf(meeting);
                            return (
                            <li
                                key={meeting.id}
                                className="meeting-item"
                                onClick={() => onSelectMeeting?.(meeting.id, meeting.fileName)}
                                style={{
                                    padding: '1rem',
                                    marginBottom: '0.8rem',
                                    borderRadius: '0.5rem',
                                    backgroundColor: currentMeetingId === meeting.id ? 'rgba(59, 130, 246, 0.2)' : 'rgba(30, 41, 59, 0.5)',
                                    border: currentMeetingId === meeting.id ? '1px solid #3b82f6' : '1px solid #334155',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s',
                                    position: 'relative'
                                }}
                            >
                                {/* Hotkey Badge */}
                                {index < 26 && (
                                    <div style={{
                                        position: 'absolute',
                                        top: '-6px',
                                        left: '-6px',
                                        width: '18px',
                                        height: '18px',
                                        backgroundColor: '#64748b', // Changed to grey to distinguish
                                        color: '#fff',
                                        fontSize: '16px',
                                        fontWeight: 'bold',
                                        borderRadius: '4px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                                        zIndex: 5
                                    }}>
                                        {String.fromCharCode(65 + index)}
                                    </div>
                                )}

                                <div style={{ fontSize: '1rem', fontWeight: 500, color: '#e2e8f0', marginBottom: '0.3rem', paddingLeft: '10px', paddingRight: '20px' }}>
                                    {meeting.fileName}
                                </div>
                                <div style={{ fontSize: '1rem', color: '#94a3b8', display: 'flex', justifyContent: 'space-between', paddingLeft: '10px' }}>
                                    <span>{formatDate(meeting.createdAt)}</span>
                                    {currentMeetingId === meeting.id && <span style={{ color: '#60a5fa' }}>Running ●</span>}
                                </div>
                                <div style={{ paddingLeft: '10px' }}>
                                    <ProgressBar p={progress[meeting.id]} expectedPeople={(() => { try { return JSON.parse(meeting.attendees || '[]').length; } catch { return 0; } })()} />
                                </div>

                                {/* Delete Button */}
                                <button
                                    className="delete-btn"
                                    onClick={(e) => handleDelete(e, meeting.id)}
                                    style={{
                                        position: 'absolute',
                                        top: '10px',
                                        right: '10px',
                                        background: 'transparent',
                                        border: 'none',
                                        color: '#ef4444',
                                        cursor: 'pointer',
                                        padding: '5px',
                                        zIndex: 10
                                    }}
                                    title="이 회의 기록 삭제"
                                >
                                    🗑️
                                </button>
                            </li>
                            );
                        })}
                    </ul>
                )}

                {!loading && meetings.length === 0 && forms.length === 0 && (
                    <div style={{ textAlign: 'center', color: '#64748b', marginTop: '2rem', fontSize: '1rem' }}>
                        기록된 회의가 없습니다.
                    </div>
                )}
            </div>

        </section>
    );
}
