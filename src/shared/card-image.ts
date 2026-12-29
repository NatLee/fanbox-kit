/** Decode a local PNG from captureVisibleTab or the cropped worker reply. */
export function cardImage(data: string): Promise<ImageBitmap> {
  const prefix = 'data:image/png;base64,';
  if (!data.startsWith(prefix)) throw new TypeError('Expected a PNG data URL');
  const binary = atob(data.slice(prefix.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
}
