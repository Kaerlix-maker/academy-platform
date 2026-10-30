// Turns errors from Supabase Auth and from our database functions into clear
// Arabic messages. Unknown errors get a generic message; details are logged
// on the server, never shown to the user.

import { after } from "next/server";
import { reportError } from "./monitoring";

type AnyError = { message?: string; code?: string; status?: number } | null | undefined;

const RULES: Array<[RegExp, string]> = [
  // Supabase Auth
  [/invalid login credentials/i, "البريد أو كلمة السر غير صحيحة"],
  [/email not confirmed/i, "أكّد بريدك أولًا من الرسالة التي أرسلناها لك"],
  [/user already registered|already been registered/i, "هذا البريد مسجّل من قبل. سجّل الدخول بدلًا من ذلك"],
  [/password should be at least|weak password/i, "كلمة السر ضعيفة. استعمل 8 أحرف على الأقل مع أرقام"],
  [/rate limit|too many requests|security purposes/i, "محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة"],
  [/error sending .*email/i, "تعذّر إرسال رسالة البريد الآن. أعد المحاولة بعد دقائق، وإن تكرر الأمر راسلنا"],
  [/same password|should be different/i, "اختر كلمة سر مختلفة عن القديمة"],
  [/auth session missing|jwt expired|not authenticated/i, "انتهت جلستك. سجّل الدخول من جديد"],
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
  [/video quota exceeded/i, "تجاوزت عدد ساعات الفيديو المتاحة لك. احذف فيديوهات قديمة، أو انتظر الترقية التلقائية بعد أول دفعة من طلابك"],
  [/video storage full/i, "مساحة الفيديو في المنصة ممتلئة مؤقتًا. تواصل مع الإدارة"],
  [/too many videos in this lesson/i, "الحد الأقصى 10 فيديوهات في الدرس الواحد"],
  [/not allowed|permission denied|row-level security|admin only/i, "ليست لديك صلاحية لهذا الإجراء"],
  [/fetch failed|network|failed to fetch/i, "تعذّر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة"],
];

export const GENERIC_ERROR = "حدث خطأ غير متوقع. أعد المحاولة بعد قليل";

export function toArabicError(error: AnyError): string {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`;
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
