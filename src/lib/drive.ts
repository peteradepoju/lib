import { gfetch, gjson } from "./google";

// A small Google Drive client. With the drive.file permission lib can only see files it made,
// never the rest of your Drive. Everything lives in a "Library" folder you can open yourself:
//
//   Library/
//     sync/         one JSON file per device, merged field by field (crdt.ts)
//     Books/        the PDFs and EPUBs you add
//     Documents/    Word, Excel and PowerPoint files, and scans
//     Workshop/     files the Workshop produced, when you choose to keep them

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";

/** Multipart uploads are fine for small files; books go up in chunks so a drop doesn't restart them. */
const RESUMABLE_OVER = 4 * 1024 * 1024;
const CHUNK = 8 * 1024 * 1024;

export interface DFile { id: string; name: string; modifiedTime: string; size?: string; mimeType?: string; appProperties?: Record<string, string> }

export async function findFiles(q: string): Promise<DFile[]> {
  const out: DFile[] = [];
  let page = "";
  do {
    const u = new URL(`${API}/files`);
    u.searchParams.set("q", q);
    u.searchParams.set("fields", "nextPageToken,files(id,name,modifiedTime,size,mimeType,appProperties)");
    u.searchParams.set("pageSize", "200");
    u.searchParams.set("spaces", "drive");
    if (page) u.searchParams.set("pageToken", page);
    const r = await gjson<{ files: DFile[]; nextPageToken?: string }>(u.toString());
    out.push(...r.files);
    page = r.nextPageToken ?? "";
  } while (page);
  return out;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export async function ensureFolder(name: string, parent: string | null, tag: string): Promise<string> {
  const q = `mimeType='${FOLDER}' and trashed=false and appProperties has { key='lib' and value='${esc(tag)}' }` + (parent ? ` and '${parent}' in parents` : "");
  const found = await findFiles(q);
  if (found.length) return found.sort((a, b) => a.id.localeCompare(b.id))[0].id;
  const r = await gjson<{ id: string }>(`${API}/files?fields=id`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}), appProperties: { lib: tag } }),
  });
  return r.id;
}

export async function getMeta(id: string): Promise<DFile> {
  return gjson<DFile>(`${API}/files/${id}?fields=id,name,modifiedTime,size,mimeType,appProperties`);
}

export async function download(id: string): Promise<Response> {
  const r = await gfetch(`${API}/files/${id}?alt=media`);
  if (!r.ok) throw new Error(`Drive download ${r.status}`);
  return r;
}

/**
 * Downloads a file and reports progress, so opening a big book shows a bar rather than nothing.
 * Falls back to a plain read when the server doesn't say how long the file is.
 */
export async function downloadWithProgress(id: string, onProgress?: (fraction: number) => void): Promise<Blob> {
  const res = await download(id);
  const total = Number(res.headers.get("content-length") ?? 0);
  if (!onProgress || !total || !res.body) return res.blob();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.byteLength;
    onProgress(Math.min(1, got / total));
  }
  return new Blob(parts as BlobPart[], { type: res.headers.get("content-type") ?? "application/octet-stream" });
}

export async function createFile(name: string, parent: string, body: Blob, props: Record<string, string> = {}): Promise<DFile> {
  const meta = { name, parents: [parent], mimeType: body.type || "application/octet-stream", appProperties: { lib: "file", ...props } };
  if (body.size > RESUMABLE_OVER) return uploadResumable(meta, body);
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
  form.append("file", body);
  return gjson<DFile>(`${UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime,size`, { method: "POST", body: form });
}

/** Books can be tens of megabytes, so they go up in chunks and survive a dropped connection. */
async function uploadResumable(meta: object, body: Blob, onProgress?: (f: number) => void): Promise<DFile> {
  const start = await gfetch(`${UPLOAD}/files?uploadType=resumable&fields=id,name,modifiedTime,size`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(meta),
  });
  const url = start.headers.get("location");
  if (!start.ok || !url) throw new Error(`Drive upload ${start.status}`);
  let at = 0;
  for (;;) {
    const end = Math.min(at + CHUNK, body.size);
    const res = await fetch(url, {
      method: "PUT",
      headers: { "content-range": `bytes ${at}-${end - 1}/${body.size}` },
      body: body.slice(at, end),
    });
    if (res.status === 200 || res.status === 201) return res.json() as Promise<DFile>;
    if (res.status === 308) {
      const range = res.headers.get("range");
      at = range ? Number(range.split("-")[1]) + 1 : end;
      onProgress?.(at / body.size);
      continue;
    }
    throw new Error(`Drive upload ${res.status}`);
  }
}

export async function createFileProgress(name: string, parent: string, body: Blob, props: Record<string, string>, onProgress: (f: number) => void): Promise<DFile> {
  return uploadResumable({ name, parents: [parent], mimeType: body.type || "application/octet-stream", appProperties: { lib: "file", ...props } }, body, onProgress);
}

export async function updateFile(id: string, body: Blob): Promise<DFile> {
  return gjson<DFile>(`${UPLOAD}/files/${id}?uploadType=media&fields=id,name,modifiedTime,size`, {
    method: "PATCH", headers: { "content-type": body.type || "application/octet-stream" }, body,
  });
}

export async function renameFile(id: string, name: string): Promise<void> {
  await gjson(`${API}/files/${id}?fields=id`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
}

export async function trashFile(id: string): Promise<void> {
  const r = await gfetch(`${API}/files/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) });
  if (!r.ok && r.status !== 404) throw new Error(`Drive trash ${r.status}`);
}

export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;
export const fileUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;
