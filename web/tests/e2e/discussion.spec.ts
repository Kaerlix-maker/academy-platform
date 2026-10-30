import { expect, test, type Page } from "@playwright/test";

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

test("student asks in the class discussion; the teacher answers, pins it and it becomes resolved", async ({ page }) => {
  test.skip(!ready, "set E2E_* test account variables");
  test.setTimeout(150_000);
  const stamp = Date.now();
  const className = `قسم النقاش ${stamp}`;
  const question = `كيف أحسب النهاية؟ ${stamp}`;

  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.waitForURL(/\/teacher\/classes\//);
  const teacherClass = page.url();
  await logout(page);

  // --- student asks (an empty title is refused first)
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  await page.getByRole("link", { name: "النقاش", exact: true }).click();
  await page.waitForURL(/\/discussion\/[^/]+$/);
  const listUrl = page.url();
  await expect(page.getByText("لا أسئلة بعد")).toBeVisible();
  await page.getByRole("button", { name: "انشر السؤال" }).click();
  await expect(page.locator("#t-title-err")).toBeVisible();
  await page.fill("#t-title", question);
  await page.fill("#t-body", "لم أفهم التمرين 3 <script>alert(1)</script>");
  await page.fill("#t-chapter", "النهايات");
  await page.getByRole("button", { name: "انشر السؤال" }).click();
  await page.waitForURL(/\/discussion\/[^/]+\/[^/]+$/);
  const threadUrl = page.url();
  await expect(page.getByText("<script>alert(1)</script>", { exact: false })).toBeVisible(); // shown as text, never run
  await expect(page.getByText("بانتظار جواب")).toBeVisible();
  await expect(page.getByRole("button", { name: "ثبّت السؤال" })).toHaveCount(0); // students cannot pin
  await logout(page);

  // --- teacher sees "1 unanswered", replies, pins, marks the answer
  await login(page, T);
  await page.goto(teacherClass);
  await expect(page.getByRole("link", { name: /^النقاش/ })).toContainText("1 بلا جواب");
  await page.goto(threadUrl);
  await page.fill("#r-body", "اقسم على أعلى قوة لـ x في البسط والمقام.");
  await page.getByRole("button", { name: "انشر الرد" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشر ردك" })).toBeVisible();
  const reply = page.locator("article", { hasText: "اقسم على أعلى قوة" });
  await expect(reply.getByText("الأستاذ")).toBeVisible();
  await page.getByRole("button", { name: "ثبّت السؤال" }).click();
  await expect(page.getByRole("button", { name: "إلغاء التثبيت" })).toBeVisible();
  await reply.getByRole("button", { name: "أفضل جواب" }).click();
  await expect(page.getByText("تمّت الإجابة")).toBeVisible();
  await page.goto(teacherClass);
  await expect(page.getByRole("link", { name: /^النقاش/ })).not.toContainText("بلا جواب");
  await logout(page);

  // --- student: resolved and pinned in the list; "unanswered" filter is empty
  await login(page, S);
  await page.goto(listUrl);
  const row = page.locator("li", { hasText: question });
  await expect(row.getByLabel("مُجاب")).toBeVisible();
  await expect(row.getByLabel("مثبّت")).toBeVisible();
  await page.getByRole("link", { name: "بلا جواب" }).click();
  await expect(page.getByText("كل الأسئلة مُجابة")).toBeVisible();
});
