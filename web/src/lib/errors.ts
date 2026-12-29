// Turns errors from Supabase Auth and from our database functions into clear
// Arabic messages. Unknown errors get a generic message; details are logged
// on the server, never shown to the user.

import { after } from "next/server";
import { reportError } from "./monitoring";

type AnyError = { name?: string; message?: string; code?: string; status?: number } | null | undefined;

// Problems only the platform owner can fix (Supabase settings): the user gets a
// clear message, and they are still sent to monitoring.
const OWNER_MUST_FIX = /email_address_not_authorized|error sending .*email|signup_disabled|email_provider_disabled|over_email_send_rate_limit email rate limit/i;

const RULES: Array<[RegExp, string]> = [
  // Supabase Auth
  [/invalid login credentials/i, "البريد أو كلمة السر غير صحيحة"],
  [/email not confirmed/i, "أكّد بريدك أولًا من الرسالة التي أرسلناها لك"],
  [/user already registered|already been registered/i, "هذا البريد مسجّل من قبل. سجّل الدخول بدلًا من ذلك"],
  [/weak_password|password should (be at least|contain)|weak password/i, "كلمة السر ضعيفة أو شائعة. اخلط حروفًا كبيرة وصغيرة وأرقامًا ورموزًا"],
  [/password cannot be longer/i, "كلمة السر طويلة جدًا"],
  [/email_address_not_authorized/i, "تعذّر إرسال رسالة البريد إلى هذا العنوان. راسل إدارة المنصة"],
  [/email_address_invalid/i, "هذا البريد غير مقبول. تأكد من كتابته أو استعمل بريدًا آخر"],
  [/signup_disabled|email_provider_disabled/i, "التسجيل متوقف حاليًا. راسل إدارة المنصة"],
  [/user_banned/i, "هذا الحساب موقوف. راسل إدارة المنصة"],
  [/otp_expired/i, "الرابط منتهي الصلاحية أو استُعمل من قبل"],
  [/reauthentication_needed/i, "لحماية حسابك، اطلب رابط تغيير كلمة السر من صفحة «نسيت كلمة السر»"],
  [/email rate limit/i, "أُرسلت رسائل كثيرة من المنصة الآن. أعد المحاولة بعد ساعة"],
  [/rate limit|too many requests|security purposes/i, "محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة"],
  [/error sending .*email/i, "تعذّر إرسال رسالة البريد الآن. أعد المحاولة بعد دقائق، وإن تكرر الأمر راسلنا"],
  [/same password|should be different/i, "اختر كلمة سر مختلفة عن القديمة"],
  [/auth session missing|session_not_found|refresh_token_not_found|jwt expired|not authenticated/i, "انتهت جلستك. سجّل الدخول من جديد"],
  // Our database functions
  [/too many attempts/i, "محاولات خاطئة كثيرة. أعد المحاولة بعد ساعة"],
  [/you were removed from this class/i, "أخرجك الأستاذ من هذا القسم، فلا يمكنك العودة بالكود"],
  [/only teachers can join a school/i, "حسابات الطلاب لا تنضم إلى المدارس كأساتذة"],
  [/you already own this academy/i, "هذه أكاديميتك أنت، لا تحتاج إلى الانضمام إليها"],
  [/you were removed from this school/i, "أخرجك صاحب المدرسة، فلا يمكنك العودة بالكود"],
  [/teacher is not part of this academy/i, "هذا الأستاذ ليس من أساتذة المدرسة"],
  [/only the academy owner can reassign/i, "صاحب المدرسة فقط يستطيع تغيير أستاذ القسم"],
  [/lesson does not belong|invalid storage path/i, "الملف لا يخص هذا الدرس"],
  [/lesson_files_mime_check/i, "نوع الملف غير مسموح"],
  [/only students can join/i, "حسابات الأساتذة لا تنضم إلى الأقسام"],
  [/monthly price must be at least/i, "السعر أقل من الحد الأدنى المسموح"],
  [/monthly price must be at most/i, "السعر أعلى من الحد الأقصى المسموح"],
  [/academies_owner_id_key|duplicate key.*academ/i, "لديك أكاديمية بالفعل"],
  [/quiz has no questions|published quiz needs at least one question/i, "أضف سؤالًا واحدًا على الأقل قبل نشر الاختبار"],
  [/quiz already answered by students/i, "أجاب بعض الطلاب على هذا الاختبار، فلا يمكن تعديل أسئلته"],
  [/quiz already submitted/i, "أجبت على هذا الاختبار من قبل. لكل طالب محاولة واحدة"],
  [/answers do not match the questions/i, "تغيّرت أسئلة الاختبار. حدّث الصفحة وأعد الإجابة"],
  [/video quota exceeded/i, "تعذّر رفع هذا الفيديو حاليًا. تواصل مع إدارة المنصة وسنحلّ الأمر بسرعة"],
  [/video storage full/i, "تعذّر رفع هذا الفيديو حاليًا. تواصل مع إدارة المنصة وسنحلّ الأمر بسرعة"],
  [/too many videos in this lesson/i, "الحد الأقصى 10 فيديوهات في الدرس الواحد"],
  [/not allowed|permission denied|row-level security|admin only/i, "ليست لديك صلاحية لهذا الإجراء"],
  [/AuthRetryableFetchError|fetch failed|network|failed to fetch/i, "تعذّر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة"],
];

export const GENERIC_ERROR = "حدث خطأ غير متوقع. أعد المحاولة بعد قليل";

export function toArabicError(error: AnyError): string {
  const text = `${error?.name ?? ""} ${error?.code ?? ""} ${error?.message ?? ""}`;
  if (OWNER_MUST_FIX.test(text)) reportUnexpected(error);
  for (const [pattern, message] of RULES) {
    if (pattern.test(text)) return message;
  }
  reportUnexpected(error);
  return GENERIC_ERROR;
}

// Errors we have no Arabic message for are, by definition, unexpected: send them
// to monitoring after the response (so the user never waits for it).
function reportUnexpected(error: AnyError) {
  const err = new Error(`${error?.code ?? "no-code"}: ${error?.message ?? "unknown error"}`);
  err.name = "UnexpectedServerError";
  try {
    after(() => reportError(err, { runtime: "server" }));
  } catch {
    void reportError(err, { runtime: "server" }); // outside a request (tests, scripts)
  }
}
