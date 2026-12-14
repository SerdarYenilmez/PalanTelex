import type { ImageRotator, VisionImage } from './visionService';

/**
 * Browser / Capacitor-WebView image rotator (canvas based, no dependencies).
 * Falls back to a clear error in non-DOM environments (Node tests inject a fake rotator).
 */
function toBlob(image: VisionImage): Blob {
  if (typeof image.data === 'string') {
    const bin = atob(image.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: image.mimeType });
  }
  return new Blob([image.data as BlobPart], { type: image.mimeType });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => resolve(String(fr.result).split(',')[1] ?? '');
    fr.readAsDataURL(blob);
  });
}

export const canvasRotator: ImageRotator = async (image, deg) => {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error('canvasRotator requires a browser environment');
  }
  const bmp = await createImageBitmap(toBlob(image));
  const swap = deg === 90 || deg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? bmp.height : bmp.width;
  canvas.height = swap ? bmp.width : bmp.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas not available');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  const blob: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.92));
  return { data: await blobToBase64(blob), mimeType: 'image/jpeg', name: image.name };
};
