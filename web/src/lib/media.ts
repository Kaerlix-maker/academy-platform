// Lesson media rules, shared by the browser (early feedback) and the server
// (final say). Must match the database CHECK constraints in migration 004.

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_FILE_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "صورة",
  "image/png": "صورة",
  "image/webp": "صورة",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.ms-powerpoint": "PowerPoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
};

export const ACCEPT_ATTR = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.ppt,.pptx";

export function checkFile(file: { size: number; type: string }): string | null {
  if (!ALLOWED_FILE_TYPES[file.type]) return "نوع الملف غير مسموح. المسموح: PDF، صور، Word، PowerPoint.";
  if (file.size <= 0) return "الملف فارغ.";
  if (file.size > MAX_FILE_BYTES) return "حجم الملف أكبر من 10 ميغابايت. ضع الملفات الكبيرة والفيديوهات كرابط.";
  return null;
}

// Storage key: no user-controlled characters except a safe extension.
export function storageKey(classId: string, lessonId: string, fileName: string, random: string) {
  const ext = (fileName.match(/\.([a-zA-Z0-9]{1,5})$/)?.[1] ?? "bin").toLowerCase();
  return `${classId}/${lessonId}/${random}.${ext}`;
}

export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} ك.ب`;
  return `${(n / (1024 * 1024)).toFixed(1)} م.ب`;
}

const VIDEO_HOST = /^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be|drive\.google\.com|vimeo\.com)\//;

export function isAllowedVideoUrl(url: string) {
  return url.length <= 500 && VIDEO_HOST.test(url);
}

// Returns a privacy-friendly embed URL for YouTube, or null for other hosts
// (those are shown as a link that opens in a new tab).
export function youtubeEmbed(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  let id: string | null = null;
  if (u.hostname === "youtu.be") id = u.pathname.slice(1);
  else if (/(^|\.)youtube\.com$/.test(u.hostname)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (u.pathname.startsWith("/embed/") || u.pathname.startsWith("/shorts/") || u.pathname.startsWith("/live/"))
      id = u.pathname.split("/")[2] ?? null;
  }
  if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
  return `https://www.youtube-nocookie.com/embed/${id}`;
}
