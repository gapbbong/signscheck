/**
 * 선생님이 올린 도장(PNG/JPG) 이미지를 서명 칸에 맞게 자동 보정한다.
 *  1) 흰 배경(JPG 등)은 투명으로 바꾸고
 *  2) 도장 주변 여백을 잘라내고
 *  3) 서명판 가운데에 비율을 지켜 꽉 차게 그린다.
 */
export function loadImageFile(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했습니다.')); };
        img.src = url;
    });
}

/** 큰 사진은 줄여서(긴 변 1000px) 처리하고, 흰 배경을 투명으로 바꾼다. */
function whiteToTransparent(img: HTMLImageElement): HTMLCanvasElement {
    const k = Math.min(1, 1000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
        const m = Math.min(p[i], p[i + 1], p[i + 2]); // 밝을수록 배경
        if (m >= 245) p[i + 3] = 0;
        else if (m > 205) p[i + 3] = Math.min(p[i + 3], Math.round(((245 - m) / 40) * 255));
    }
    ctx.putImageData(d, 0, 0);
    return c;
}

/** 도장 파일을 서명판 캔버스에 맞춰 그린다. 그려졌으면 true */
export async function drawStampOnCanvas(file: File, target: HTMLCanvasElement): Promise<boolean> {
    const img = await loadImageFile(file);
    const src = whiteToTransparent(img);
    // 내용이 있는 영역만 찾기
    const w = src.width, h = src.height;
    const data = src.getContext('2d')!.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 20) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
    }
    if (maxX < 0) return false;
    const cw = maxX - minX + 1, ch = maxY - minY + 1;
    const r = Math.min((target.width * 0.92) / cw, (target.height * 0.92) / ch);
    const dw = cw * r, dh = ch * r;
    const ctx = target.getContext('2d')!;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, minX, minY, cw, ch, (target.width - dw) / 2, (target.height - dh) / 2, dw, dh);
    return true;
}
