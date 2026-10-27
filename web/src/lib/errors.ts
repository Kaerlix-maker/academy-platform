// Turns errors from Supabase Auth and from our database functions into clear
// Arabic messages. Unknown errors get a generic message; details are logged
// on the server, never shown to the user.

type AnyError = { message?: string; code?: string; status?: number } | null | undefined;

const RULES: Array<[RegExp, string]> = [
  // Supabase Auth
  [/invalid login credentials/i, "البريد أو كلمة السر غير صحيحة"],
  [/email not confirmed/i, "أكّد بريدك أولًا من الرسالة التي أرسلناها لك"],
  [/user already registered|already been registered/i, "هذا البريد مسجّل من قبل. سجّل الدخول بدلًا من ذلك"],
  [/password should be at least|weak password/i, "كلمة السر ضعيفة. استعمل 8 أحرف على الأقل مع أرقام"],
  [/rate limit|too many requests|security purposes/i, "محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة"],
  [/same password|should be different/i, "اختر كلمة سر مختلفة عن القديمة"],
  [/auth session missing|jwt expired|not authenticated/i, "انتهت جلستك. سجّل الدخول من جديد"],
  // Our database functions
  [/too many attempts/i, "محاولات خاطئة كثيرة. أعد المحاولة بعد ساعة"],
  [/you were removed from this class/i, "أخرجك الأستاذ من هذا القسم، فلا يمكنك العودة بالكود"],
  [/only students can join/i, "حسابات الأساتذة لا تنضم إلى الأقسام"],
  [/monthly price must be at least/i, "السعر أقل من الحد الأدنى المسموح"],
  [/monthly price must be at most/i, "السعر أعلى من الحد الأقصى المسموح"],
  [/academies_owner_id_key|duplicate key.*academ/i, "لديك أكاديمية بالفعل"],
  [/not allowed|permission denied|row-level security|admin only/i, "ليست لديك صلاحية لهذا الإجراء"],
  [/fetch failed|network|failed to fetch/i, "تعذّر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة"],
];

export const GENERIC_ERROR = "حدث خطأ غير متوقع. أعد المحاولة بعد قليل";

export function toArabicError(error: AnyError): string {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`;
  for (const [pattern, message] of RULES) {
    if (pattern.test(text)) return message;
  }
  return GENERIC_ERROR;
}
