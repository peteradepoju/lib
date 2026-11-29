import { unzipSync } from "fflate";

// EPUBs are zip files. fflate reads them in one pass, in the browser and in tests alike,
// for a fraction of the size of a full zip library.

export type Zip = Map<string, Uint8Array>;

export function openZip(data: ArrayBuffer | Uint8Array): Zip {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const files = unzipSync(bytes);
  return new Map(Object.entries(files));
}

const decoder = new TextDecoder("utf-8");
export const zipText = (zip: Zip, path: string): string | undefined => {
  const f = zip.get(path);
  return f ? decoder.decode(f) : undefined;
};
export const zipBlob = (zip: Zip, path: string, type: string): Blob | undefined => {
  const f = zip.get(path);
  return f ? new Blob([f as BlobPart], { type }) : undefined;
};
