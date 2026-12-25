/** Trigger a browser download of `blob` under `filename`. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Download text as a file, e.g. a JSON design. */
export function downloadText(
  filename: string,
  text: string,
  mimeType = 'application/json',
): void {
  downloadBlob(filename, new Blob([text], { type: `${mimeType};charset=utf-8` }));
}
