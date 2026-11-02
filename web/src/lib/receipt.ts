// Payment receipts (BaridiMob screenshots or PDFs), uploaded from the browser
// to the private "payment-receipts" bucket under <userId>/.
//
// Phone screenshots are often 2-5 MB; the free Supabase plan has 1 GB of
// storage, so images are shrunk in the browser before upload (longest side
// 1600 px, JPEG ~75%): typically 150-400 KB, still perfectly readable.

export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_RECEIPT = 5 * 1024 * 1024;
export const RECEIPT_ACCEPT = RECEIPT_TYPES.join(",");
const MAX_SIDE = 1600;
const QUALITY = 0.75;

/** Arabic error for an invalid receipt, or null when it is acceptable. */
export function checkReceipt(file: File | null): string | null {
  if (!file) return "أرفق صورة الإيصال.";
  if (!RECEIPT_TYPES.includes(file.type)) return "صورة (JPG، PNG) أو PDF فقط.";
  if (file.size > MAX_RECEIPT) return "حجم الإيصال أكبر من 5 ميغابايت.";
  return null;
}

/** Target size keeping the aspect ratio, never upscaling. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Shrinks an image receipt; PDFs and anything that fails are returned unchanged. */
export async function compressReceipt(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // transparent PNG areas become white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function receiptExtension(file: File): string {
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "application/pdf") return "pdf";
  return (file.name.match(/\.([a-zA-Z0-9]{1,5})$/)?.[1] ?? "jpg").toLowerCase();
}
