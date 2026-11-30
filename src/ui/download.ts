/** Save bytes as a file via a temporary link (works in iPadOS Safari, which offers Save to Files). */
export function download(data: Uint8Array<ArrayBuffer>, type: string, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** File-name-safe text, or a date-time stamp when empty. */
export function fileStamp(text = ''): string {
  const safe = text.replace(/[^\p{L}\p{N} _-]+/gu, '').trim();
  return safe || `piano-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
}
