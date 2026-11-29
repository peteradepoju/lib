/**
 * Hands a file to the person. The anchor goes into the document before it is clicked: a detached
 * one does not always have its download attribute honoured, and the file then arrives called
 * "download", with no extension and no name.
 */
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
