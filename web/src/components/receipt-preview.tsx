// Shows a payment receipt from a short-lived signed URL (image inline, PDF as a link).
export function ReceiptPreview({ url, path, alt }: { url: string | null | undefined; path: string | null; alt: string }) {
  if (!url) return <p className="text-sm text-pen">الإيصال غير متاح.</p>;
  if (path?.toLowerCase().endsWith(".pdf")) {
    return <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">افتح الإيصال (PDF)</a>;
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl border border-white/10 bg-black/30">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={alt} className="max-h-72 w-full object-contain" />
    </a>
  );
}
