/** 업로드 직후 다른 화면(서식 서명 만들기)으로 파일을 넘길 때 쓰는 메모리 보관함 (새로고침하면 사라짐) */
let pending: File | null = null;
export const setPendingFile = (f: File | null) => { pending = f; };
export const takePendingFile = (): File | null => { const f = pending; pending = null; return f; };
