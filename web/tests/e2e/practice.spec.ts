import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const ready = Boolean(T.email && T.password && S.email && S.password);

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.fill("#f-email", who.email);
  await page.fill("#f-password", who.password);
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(/\/(teacher|student)$/);
}
async function logout(page: Page) {
  await page.getByRole("button", { name: "خروج" }).last().click();
  await page.waitForURL(/\/login$/);
}

test("practice bank by chapter: the student's weak chapter is detected and trained first; the teacher sees it", async ({ page }) => {
  test.skip(!ready, "set E2E_* test account variables");
  test.setTimeout(150_000);
  const stamp = Date.now();
  const className = `قسم التدريب ${stamp}`;

  // --- teacher: practice bank with 2 chapters x 2 questions (right answer = "صح")
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.waitForURL(/\/teacher\/classes\//);
  const classUrl = page.url();
  await page.fill("#quiz-title", "بنك تدريب");
  await page.selectOption("#quiz-kind", "practice");
  await page.getByRole("button", { name: "أنشئ الاختبار" }).click();
  await page.waitForURL(/\/teacher\/quizzes\//);
  await expect(page.getByText("بنك تدريب (بلا علامة)")).toBeVisible();
  for (const [chapter, n] of [["الدوال", 1], ["الدوال", 2], ["الاحتمالات", 1], ["الاحتمالات", 2]] as const) {
    await page.fill("#q-chapter", chapter);
    await page.fill("#q-prompt", `${chapter} سؤال ${n}`);
    await page.fill("#q-choice0", "صح");
    await page.fill("#q-choice1", "خطأ");
    await page.check("#q-correct0");
    await page.getByRole("button", { name: "أضف السؤال" }).click();
    await expect(page.getByText(`${chapter} سؤال ${n}`)).toBeVisible();
  }
  await page.getByRole("button", { name: "انشر الاختبار للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشر" })).toBeVisible();

  // an exercise in the bank, same chapter: it will be suggested when the student is weak there
  await page.goto(classUrl);
  await page.getByText("أضف تمرينًا أو موضوعًا").click();
  await page.fill("#bank-title", `تمرين الاحتمالات ${stamp}`);
  await page.fill("#bank-chapter", "الاحتمالات");
  await page.getByRole("button", { name: "أضف إلى البنك" }).click();
  await page.waitForURL(/\/teacher\/bank\//);
  await page.getByLabel("ملف نص التمرين").setInputFiles(path.join(__dirname, "fixtures", "cours.pdf"));
  await expect(page.locator("p[role=status]", { hasText: "رُفع نص التمرين" })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await page.getByRole("button", { name: "انشر للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشر" })).toBeVisible();
  await logout(page);

  // --- student: the bank is not a quiz in the list, but feeds "my progress"
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  const studentClass = page.url();
  await expect(page.getByRole("heading", { name: "اختبارات QCM" })).toHaveCount(0); // practice bank is not a graded quiz
  await expect(page.getByText("لم تتدرّب بعد").first()).toBeVisible();
  await page.getByRole("link", { name: "تدرّب على نقاط ضعفي" }).click();
  await page.waitForURL(/\/student\/practice\//);

  // answer الدوال right, الاحتمالات wrong
  const sets = page.locator("fieldset");
  await expect(sets).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    const set = sets.nth(i);
    const isFunctions = ((await set.textContent()) ?? "").includes("الدوال سؤال");
    await set.getByRole("radio").nth(isFunctions ? 0 : 1).check();
  }
  await page.getByRole("button", { name: /صحّح إجاباتي/ }).click();
  await expect(page.getByRole("status")).toContainText("2 / 4");
  await expect(page.getByText("الصحيحة")).toHaveCount(4);

  // progress: الدوال 100%, الاحتمالات 0%; the next set starts with الاحتمالات
  await page.goto(studentClass);
  const progress = page.locator("section", { has: page.getByRole("heading", { name: "تقدّمي حسب الفصول" }) });
  await expect(progress.locator("[data-chapter=\"الدوال\"]")).toContainText("100%");
  await expect(progress.locator("[data-chapter=\"الاحتمالات\"]")).toContainText("0%");
  // the weak chapter suggests the bank exercise; the strong one suggests nothing
  await expect(progress.locator("[data-chapter=\"الاحتمالات\"]").getByTestId("suggested")).toContainText(`تمرين الاحتمالات ${stamp}`);
  await expect(progress.locator("[data-chapter=\"الدوال\"]").getByTestId("suggested")).toHaveCount(0);
  await page.getByRole("link", { name: "تدرّب على نقاط ضعفي" }).click();
  await expect(page.locator("fieldset").first()).toContainText("الاحتمالات");
  await logout(page);

  // --- teacher: the class view flags الاحتمالات
  await login(page, T);
  await page.goto(classUrl);
  const level = page.locator("section", { has: page.getByRole("heading", { name: "مستوى القسم حسب الفصول" }) });
  await expect(level.locator("li").first()).toContainText("الاحتمالات");
  await expect(level.locator("li").first()).toContainText("0%");
  await expect(level.locator("li").first()).toContainText("1 يحتاجون مساعدة");
});
