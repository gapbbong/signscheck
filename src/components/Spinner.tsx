"use client";

/** 로딩 스피너. 글자 색을 따라가므로 어두운/밝은 화면 모두에서 보입니다. label을 주면 옆에 글자가 붙습니다. */
export default function Spinner({ label, size = 20, inline = false }: { label?: string; size?: number; inline?: boolean }) {
    return (
        <span role="status" aria-live="polite" style={{ display: inline ? 'inline-flex' : 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem' }}>
            <span className="ui-spinner" style={{ width: size, height: size, borderWidth: Math.max(2, Math.round(size / 8)) }} aria-hidden="true" />
            {label && <span>{label}</span>}
        </span>
    );
}
