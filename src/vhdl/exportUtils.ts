import { FileCategory, VhdlFile } from './types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports an SVG DOM element as `.svg` or 2x-resolution `.png`.
 */
export function exportSvgElement(
  svgEl: SVGSVGElement,
  fileBaseName: string,
  format: 'svg' | 'png',
  opts?: {
    bgColor?: string;
    width?: number;
    height?: number;
    stripPanZoom?: boolean;
  }
) {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const bgColor = opts?.bgColor ?? '#0a0c10';

  if (opts?.stripPanZoom) {
    const firstG = clone.querySelector('g[transform]');
    if (firstG) {
      firstG.removeAttribute('transform');
    }
  }

  const w = Math.max(100, Math.round(opts?.width ?? (svgEl.viewBox.baseVal.width || svgEl.clientWidth || 800)));
  const h = Math.max(100, Math.round(opts?.height ?? (svgEl.viewBox.baseVal.height || svgEl.clientHeight || 500)));

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  if (!clone.getAttribute('viewBox') || opts?.stripPanZoom) {
    clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', '100%');
  bgRect.setAttribute('height', '100%');
  bgRect.setAttribute('fill', bgColor);
  clone.insertBefore(bgRect, clone.firstChild);

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(clone);

  if (format === 'svg') {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, `${fileBaseName}.svg`);
    return;
  }

  const img = new Image();
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) triggerDownload(pngBlob, `${fileBaseName}.png`);
        URL.revokeObjectURL(svgUrl);
      }, 'image/png');
    } else {
      URL.revokeObjectURL(svgUrl);
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(svgUrl);
  };
  img.src = svgUrl;
}

// ---------- Pure-TS PKZIP (STORE) Builder for Vivado Project Export ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function inferFolder(f: VhdlFile): string {
  const lower = f.name.toLowerCase();
  const cat: FileCategory =
    f.category ??
    (lower.endsWith('.xdc')
      ? 'constraint'
      : /(^|_)tb(_|\.)|testbench/i.test(lower)
        ? 'simulation'
        : 'design');
  if (cat === 'constraint') return 'constraints';
  if (cat === 'simulation') return 'sim';
  return 'src';
}

export function buildProjectZip(files: VhdlFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const pathStr = `${inferFolder(f)}/${f.name}`;
    const nameBytes = encoder.encode(pathStr);
    const dataBytes = encoder.encode(f.content);
    const crc = crc32(dataBytes);

    // Local file header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central directory header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, dataBytes);
    centralParts.push(cdh);
    offset += lfh.length + dataBytes.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function downloadProjectZip(files: VhdlFile[], zipBaseName: string) {
  const bytes = buildProjectZip(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  triggerDownload(blob, `${zipBaseName}.zip`);
}

// ---------- URL Hash Project Sharing (Serverless) ----------

export function encodeProjectShareHash(
  topEntity: string | undefined,
  files: VhdlFile[]
): string {
  const payload = JSON.stringify({
    t: topEntity,
    f: files.map((file) => ({ n: file.name, c: file.category, s: file.content })),
  });
  const utf8 = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < utf8.length; i++) {
    bin += String.fromCharCode(utf8[i]);
  }
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#project=${b64}`;
}

export function decodeProjectShareHash(
  hash: string
): { topEntity?: string; files: VhdlFile[] } | null {
  const prefix = '#project=';
  if (!hash || !hash.startsWith(prefix)) return null;
  try {
    let b64 = hash.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as {
      t?: string;
      f?: { n: string; c?: FileCategory; s: string }[];
    };
    if (!Array.isArray(parsed.f) || parsed.f.length === 0) return null;
    const files: VhdlFile[] = parsed.f.map((item, idx) => ({
      id: `shared_${Date.now()}_${idx}`,
      name: item.n,
      category: item.c ?? 'design',
      content: item.s,
    }));
    return { topEntity: parsed.t, files };
  } catch {
    return null;
  }
}
