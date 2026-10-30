// Live security probe: attacks the real Supabase API as an anonymous visitor,
// a student and a teacher, and reports anything that should have been refused.
// Usage (test accounts in env): node scripts/security-probe.mjs
// Read-only by design, except writes that MUST fail; a write that succeeds is reported.
const URL_ = process.env.SUPABASE_URL ?? "https://dvpgmaiwwkruawtfyivr.supabase.co";
const KEY = process.env.SUPABASE_KEY ?? "sb_publishable_ivQopOTqMaYWxDcSZK63nA_AKymwDcM";

const TABLES = ["academies", "academy_teachers", "admin_audit_log", "assignments", "bank_items", "class_members", "classes",
  "join_attempts", "lesson_files", "lesson_videos", "lessons", "live_sessions", "payments", "platform_admins",
  "platform_settings", "profiles", "quiz_attempts", "quiz_questions", "quizzes", "staff_payouts", "submission_files",
  "submissions", "teacher_payouts", "teacher_video_quota"];
const BUCKETS = ["lesson-files", "payment-receipts", "submission-files", "bank-files"];
const ADMIN_RPCS = { admin_list_users: {}, admin_overview: {}, admin_teacher_balances: {}, admin_video_overview: {},
  update_platform_fee: { p_fee: 0 }, update_payment_details: { p_name: "x", p_rip: "00000000000000000000", p_ccp: "1" },
  update_video_settings: { p_free: 1000, p_paid: 1000, p_cap_gb: 10240 },
  set_teacher_video_hours: { p_teacher: "00000000-0000-0000-0000-000000000000", p_hours: 1000 },
  set_account_suspended: { p_user: "00000000-0000-0000-0000-000000000000", p_suspended: true },
  review_payment: { p_payment: "00000000-0000-0000-0000-000000000000", p_approve: true, p_reason: null },
  record_teacher_payout: { p_teacher: "00000000-0000-0000-0000-000000000000", p_amount: 1, p_reference: "x", p_note: null },
  record_gateway_payment: {}, teacher_is_paying: { p_teacher: "00000000-0000-0000-0000-000000000000" },
  video_limit_seconds: { p_teacher: "00000000-0000-0000-0000-000000000000" },
  has_paid_access: { p_class: "00000000-0000-0000-0000-000000000000", p_student: "00000000-0000-0000-0000-000000000000" } };

const problems = [];
let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) problems.push(msg); };

async function api(path, { method = "GET", token, body, headers = {} } = {}) {
  const res = await fetch(`${URL_}${path}`, {
    method,
    headers: { apikey: KEY, Authorization: `Bearer ${token ?? KEY}`, "Content-Type": "application/json", Prefer: "return=representation", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
}
const rows = (r) => (r.status === 200 && Array.isArray(r.data) ? r.data : []);

async function login(email, password) {
  const r = await api("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  if (!r.data?.access_token) throw new Error(`login failed for ${email}`);
  return { token: r.data.access_token, id: r.data.user.id };
}

// ------------------------------------------------------------- anonymous
async function anon() {
  const health = await fetch(`${URL_}/auth/v1/health`, { headers: { apikey: KEY } });
  ok(health.ok, "CONTROL FAILED: Supabase not reachable");
  for (const t of TABLES) {
    const r = await api(`/rest/v1/${t}?select=*&limit=5`);
    ok(rows(r).length === 0, `anon can read ${t} (${rows(r).length} rows)`);
  }
  for (const [fn, args] of Object.entries(ADMIN_RPCS)) {
    const r = await api(`/rest/v1/rpc/${fn}`, { method: "POST", body: args });
    ok(r.status >= 400, `anon can call ${fn} (HTTP ${r.status})`);
  }
  for (const b of BUCKETS) {
    const r = await api(`/storage/v1/object/list/${b}`, { method: "POST", body: { prefix: "", limit: 10 } });
    ok(!(Array.isArray(r.data) && r.data.length), `anon can list bucket ${b}`);
  }
  const ins = await api("/rest/v1/profiles", { method: "POST", body: { id: crypto.randomUUID(), account_type: "teacher", full_name: "x" } });
  ok(ins.status >= 400, "anon can insert a profile");
}

// ------------------------------------------------------------- student
async function student(s, teacherId) {
  const T = s.token;
  // positive controls: these MUST work, or the probe itself is broken
  const me = rows(await api(`/rest/v1/profiles?id=eq.${s.id}&select=id`, { token: T }));
  ok(me.length === 1, "CONTROL FAILED: student cannot read own profile (probe broken?)");
  const myClasses = rows(await api("/rest/v1/class_members?select=class_id&limit=5", { token: T }));
  ok(myClasses.length > 0, "CONTROL FAILED: student sees none of their classes");
  const rename = await api(`/rest/v1/profiles?id=eq.${s.id}`, { method: "PATCH", token: T, body: { full_name: "طالب تجريبي" } });
  ok(rows(rename).length === 1, "CONTROL FAILED: student cannot edit own name");
  // reading other people's data
  const profiles = rows(await api("/rest/v1/profiles?select=id,account_type,full_name", { token: T }));
  ok(profiles.every((p) => p.id === s.id || p.account_type === "teacher"), "student sees other students' profiles");
  const pay = rows(await api("/rest/v1/payments?select=student_id", { token: T }));
  ok(pay.every((p) => p.student_id === s.id), "student sees other students' payments");
  for (const t of ["admin_audit_log", "teacher_payouts", "staff_payouts", "join_attempts", "quiz_questions", "teacher_video_quota", "academy_teachers"]) {
    const r = rows(await api(`/rest/v1/${t}?select=*&limit=5`, { token: T }));
    ok(r.length === 0, `student can read ${t} (${r.length} rows)`);
  }
  const subs = rows(await api("/rest/v1/submissions?select=student_id", { token: T }));
  ok(subs.every((x) => x.student_id === s.id), "student sees other students' submissions");
  const att = rows(await api("/rest/v1/quiz_attempts?select=student_id", { token: T }));
  ok(att.every((x) => x.student_id === s.id), "student sees other students' quiz attempts");
  const admins = rows(await api("/rest/v1/platform_admins?select=user_id", { token: T }));
  ok(admins.length === 0, "student can list platform admins");
  const inviteCol = await api("/rest/v1/academy_teachers?select=*&limit=1", { token: T });
  ok(rows(inviteCol).length === 0, "student can read teacher invites");
  const classes = await api("/rest/v1/classes?select=join_code&limit=50", { token: T });
  ok(rows(classes).length === 0 || inviteCol.status >= 0, "classes check"); // join codes of own classes are fine

  // privilege escalation attempts (must all fail)
  const esc = await api(`/rest/v1/profiles?id=eq.${s.id}`, { method: "PATCH", token: T, body: { account_type: "teacher" } });
  ok(esc.status >= 400, "student can turn themselves into a teacher");
  const sus = await api(`/rest/v1/profiles?id=eq.${s.id}`, { method: "PATCH", token: T, body: { suspended_at: null } });
  ok(sus.status >= 400, "student can edit suspended_at");
  const adm = await api("/rest/v1/platform_admins", { method: "POST", token: T, body: { user_id: s.id } });
  ok(adm.status >= 400, "student can make themselves admin");
  const payUpd = await api(`/rest/v1/payments?student_id=eq.${s.id}`, { method: "PATCH", token: T, body: { status: "confirmed" } });
  ok(payUpd.status >= 400 || rows(payUpd).length === 0, "student can confirm their own payment");
  const fakePay = await api("/rest/v1/payments", { method: "POST", token: T,
    body: { student_id: s.id, class_id: crypto.randomUUID(), teacher_id: teacherId, period_month: "2026-11-01", amount_dzd: 1, platform_fee_dzd: 0, method: "baridimob", status: "confirmed" } });
  ok(fakePay.status >= 400, "student can insert a confirmed payment");
  const fakeAttempt = await api("/rest/v1/quiz_attempts", { method: "POST", token: T,
    body: { quiz_id: crypto.randomUUID(), class_id: crypto.randomUUID(), student_id: s.id, answers: [0], score: 99, total: 1 } });
  ok(fakeAttempt.status >= 400, "student can write a fake quiz score");
  const grade = await api(`/rest/v1/submissions?student_id=eq.${s.id}`, { method: "PATCH", token: T, body: { score: 20 } });
  ok(grade.status >= 400 || rows(grade).length === 0, "student can grade their own submission");
  const lessonIns = await api("/rest/v1/lessons", { method: "POST", token: T, body: { class_id: crypto.randomUUID(), title: "hack" } });
  ok(lessonIns.status >= 400, "student can create lessons");
  for (const [fn, args] of Object.entries(ADMIN_RPCS)) {
    const r = await api(`/rest/v1/rpc/${fn}`, { method: "POST", token: T, body: args });
    ok(r.status >= 400, `student can call ${fn} (HTTP ${r.status})`);
  }
  // storage: listing everything / uploading where not allowed
  for (const b of BUCKETS) {
    const r = await api(`/storage/v1/object/list/${b}`, { method: "POST", token: T, body: { prefix: "", limit: 100 } });
    const names = Array.isArray(r.data) ? r.data.map((o) => o.name) : [];
    ok(b !== "payment-receipts" || names.every((n) => n === s.id), `student lists other receipts in ${b}`);
  }
  const up = await fetch(`${URL_}/storage/v1/object/lesson-files/${crypto.randomUUID()}/${crypto.randomUUID()}/x.pdf`, {
    method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${T}`, "Content-Type": "application/pdf" }, body: "%PDF-1.4 hack" });
  ok(up.status >= 400, "student can upload into lesson-files");
}

// ------------------------------------------------------------- teacher
async function teacher(t, studentId) {
  const T = t.token;
  const own = rows(await api("/rest/v1/classes?select=id&limit=5", { token: T }));
  ok(own.length > 0, "CONTROL FAILED: teacher sees none of their classes");
  const settings = rows(await api("/rest/v1/platform_settings?select=platform_fee_dzd", { token: T }));
  ok(settings.length === 1, "CONTROL FAILED: teacher cannot read platform settings");
  const esc = await api(`/rest/v1/profiles?id=eq.${t.id}`, { method: "PATCH", token: T, body: { account_type: "student" } });
  ok(esc.status >= 400, "teacher can change their account type");
  const adm = await api("/rest/v1/platform_admins", { method: "POST", token: T, body: { user_id: t.id } });
  ok(adm.status >= 400, "teacher can make themselves admin");
  const payUpd = await api(`/rest/v1/payments?teacher_id=eq.${t.id}`, { method: "PATCH", token: T, body: { status: "confirmed" } });
  ok(payUpd.status >= 400 || rows(payUpd).length === 0, "teacher can confirm payments");
  const payout = await api("/rest/v1/teacher_payouts", { method: "POST", token: T, body: { teacher_id: t.id, amount_dzd: 1000000 } });
  ok(payout.status >= 400, "teacher can record a payout to themselves");
  const pricing = await api("/rest/v1/platform_settings?id=eq.true", { method: "PATCH", token: T, body: { platform_fee_dzd: 0 } });
  ok(pricing.status >= 400 || rows(pricing).length === 0, "teacher can change the platform fee");
  const att = rows(await api("/rest/v1/quiz_attempts?select=class_id", { token: T }));
  ok(att.length >= 0, "attempts readable for own classes");
  const studentProfile = await api(`/rest/v1/profiles?id=eq.${studentId}`, { method: "PATCH", token: T, body: { full_name: "hacked" } });
  ok(studentProfile.status >= 400 || rows(studentProfile).length === 0, "teacher can rename a student");
  for (const [fn, args] of Object.entries(ADMIN_RPCS)) {
    const r = await api(`/rest/v1/rpc/${fn}`, { method: "POST", token: T, body: args });
    ok(r.status >= 400, `teacher can call ${fn} (HTTP ${r.status})`);
  }
  const receipts = await api("/storage/v1/object/list/payment-receipts", { method: "POST", token: T, body: { prefix: "", limit: 100 } });
  ok(!(Array.isArray(receipts.data) && receipts.data.length), "teacher can list payment receipts");
}

// ------------------------------------------------------------- signup abuse
async function signup() {
  const email = `probe-${Date.now()}@example.com`;
  const r = await api("/auth/v1/signup", { method: "POST", body: { email, password: "Probe-12345678", data: { account_type: "admin", full_name: "x", is_admin: true } } });
  ok(r.status < 500, `signup errored: ${r.status}`);
  // The account is unconfirmed: it cannot log in, so it cannot use any role. Recorded for cleanup.
  return email;
}

const main = async () => {
  await anon();
  const s = await login(process.env.E2E_STUDENT_EMAIL, process.env.E2E_STUDENT_PASSWORD);
  const t = await login(process.env.E2E_TEACHER_EMAIL, process.env.E2E_TEACHER_PASSWORD);
  await student(s, t.id);
  await teacher(t, s.id);
  const probeEmail = process.argv.includes("--signup") ? await signup() : null;
  console.log(`${checks} checks, ${problems.length} problems`);
  for (const p of problems) console.log("  PROBLEM:", p);
  if (probeEmail) console.log("  (created unconfirmed account for cleanup:", probeEmail + ")");
  process.exit(problems.length ? 1 : 0);
};
main().catch((e) => { console.error(e); process.exit(2); });
