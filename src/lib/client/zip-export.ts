import { zipSync } from "fflate";

export interface ExportFile {
  url: string;
  name: string;
  size: number;
}

/** Keeps each ZIP small enough to build in browser memory. */
const PART_BYTES = 150 * 1024 * 1024;

export function splitIntoParts(files: ExportFile[], maxBytes = PART_BYTES): ExportFile[][] {
  const parts: ExportFile[][] = [];
  let current: ExportFile[] = [];
  let bytes = 0;
  for (const f of files) {
    if (current.length && bytes + f.size > maxBytes) {
      parts.push(current);
      current = [];
      bytes = 0;
    }
    current.push(f);
    bytes += f.size;
  }
  if (current.length) parts.push(current);
  return parts;
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Downloads every file (4 at a time) and saves one ZIP per part. JPEGs are
 * stored uncompressed (level 0): recompressing them gains nothing.
 */
export async function exportZip(files: ExportFile[], onProgress: (done: number, total: number) => void) {
  const parts = splitIntoParts(files);
  let done = 0;
  for (const [p, part] of parts.entries()) {
    const entries: Record<string, Uint8Array> = {};
    let next = 0;
    const worker = async () => {
      while (next < part.length) {
        const file = part[next++];
        const res = await fetch(file.url);
        if (!res.ok) throw new Error(`download_failed:${file.name}`);
        entries[file.name] = new Uint8Array(await res.arrayBuffer());
        onProgress(++done, files.length);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    const zipped = zipSync(entries, { level: 0 });
    const suffix = parts.length > 1 ? `-bagian-${p + 1}-dari-${parts.length}` : "";
    save(new Blob([zipped as Uint8Array<ArrayBuffer>], { type: "application/zip" }), `insight-memory${suffix}.zip`);
  }
}
