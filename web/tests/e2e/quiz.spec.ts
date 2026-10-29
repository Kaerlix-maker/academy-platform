import { expect, test, type Page } from "@playwright/test";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const haveAccounts = Boolean(T.email && T.password && S.email && S.password);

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

async function addQuestion(page: Page, prompt: string, choices: string[], correct: number) {
  await page.fill("#q-prompt", prompt);
  for (const [i, c] of choices.entries()) await page.fill(`#q-choice${i}`, c);
  await page.check(`#q-correct${correct}`);
  await page.getByRole("button", { name: "أضف السؤال" }).click();
  await expect(page.getByText(prompt)).toBeVisible();
}

test("teacher builds a QCM; student answers once, gets an automatic grade; answers stay hidden before", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const stamp = Date.now();
  const className = `قسم QCM ${stamp}`;
  const title = `اختبار ${stamp}`;

  // --- teacher: class + quiz + questions
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();

  await page.fill("#quiz-title", title);
  await page.getByRole("button", { name: "أنشئ الاختبار" }).click();
  await page.waitForURL(/\/teacher\/quizzes\//);

  // cannot publish empty; a question without a marked answer is refused
  await page.getByRole("button", { name: "انشر الاختبار للطلاب" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("سؤالًا واحدًا على الأقل");
  await page.fill("#q-prompt", "سؤال بلا إجابة صحيحة");
  await page.fill("#q-choice0", "أ");
  await page.fill("#q-choice1", "ب");
  await page.getByRole("button", { name: "أضف السؤال" }).click();
  await expect(page.getByText("اختر الإجابة الصحيحة")).toBeVisible();

  await addQuestion(page, "كم يساوي 2+2؟", ["3", "4", "5"], 1);
  await addQuestion(page, "ما مشتقة e^x؟", ["e^x", "x"], 0);
  await page.getByRole("button", { name: "انشر الاختبار للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشر الاختبار" })).toBeVisible();
  const ids = await page.locator("[id]").evaluateAll((els) => els.map((e) => e.id));
  expect(new Set(ids).size).toBe(ids.length);
  await logout(page);

  // --- student: join, take the quiz (one right, one wrong)
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.waitForURL(/\/student\/quizzes\//);
  // the page must not leak which answer is right
  await expect(page.getByText("الصحيحة")).toHaveCount(0);
  await page.getByRole("radio").nth(1).check(); // "4"  (right)
  await page.getByRole("radio").nth(4).check(); // "x"  (wrong)
  await page.getByRole("button", { name: "سلّم الإجابات" }).click();
  await expect(page.getByText("1 / 2")).toBeVisible();
  await expect(page.getByText("50%")).toBeVisible();
  await expect(page.getByText("الصحيحة")).toHaveCount(2);

  // back on the class page the grade shows; the form is gone for good
  await page.getByRole("link", { name: className }).click();
  await expect(page.locator("li", { hasText: title }).getByText("1 / 2")).toBeVisible();
  await logout(page);

  // --- teacher: sees the result, questions are now locked
  await login(page, T);
  await page.locator("li", { hasText: className }).getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page.getByText("1 / 2")).toBeVisible();
  await expect(page.getByText("أُقفلت أسئلته")).toBeVisible();
  await expect(page.getByRole("button", { name: "حذف السؤال" })).toHaveCount(0);
});
