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

test("teacher pastes a deck; student reviews it with spaced repetition; a forgotten card comes back", async ({ page }) => {
  test.skip(!ready, "set E2E_* test account variables");
  test.setTimeout(150_000);
  const stamp = Date.now();
  const className = `قسم البطاقات ${stamp}`;

  // --- teacher: deck with 3 cards pasted at once (one bad line first)
  await login(page, T);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1000");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await page.fill("#deck-title", "قوانين الفيزياء");
  await page.getByRole("button", { name: "أنشئ المجموعة" }).click();
  await page.waitForURL(/\/teacher\/decks\//);
  await page.getByRole("button", { name: "انشر للطلاب" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("بطاقة واحدة على الأقل");
  await page.fill("#cards-text", "قانون نيوتن الثاني | F = m × a\nسطر بلا فاصل");
  await page.getByRole("button", { name: "أضف البطاقات" }).click();
  await expect(page.locator("#cards-text-err")).toContainText("الأسطر 2");
  await page.fill("#cards-text", "قانون نيوتن الثاني | F = m × a\nوحدة القوة | النيوتن\tN\nتاريخ اندلاع الثورة\t1 نوفمبر 1954");
  await page.getByRole("button", { name: "أضف البطاقات" }).click();
  await expect(page.locator("p[role=status]", { hasText: "أُضيفت 3 بطاقة" })).toBeVisible();
  await expect(page.getByText("1 نوفمبر 1954")).toBeVisible();
  await page.getByRole("button", { name: "انشر للطلاب" }).click();
  await expect(page.locator("p[role=status]", { hasText: "نُشرت" })).toBeVisible();
  await logout(page);

  // --- student: 3 cards today, badge on the home page
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.reload();
  await expect(page.locator("li", { hasText: className })).toContainText("3 بطاقة اليوم");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await page.waitForURL(/\/student\/classes\//);
  const classUrl = page.url();
  await expect(page.getByText("حفظت 0 من 3")).toBeVisible();
  await page.getByRole("link", { name: "راجع الآن (3)" }).click();
  await page.waitForURL(/\/student\/cards\//);

  // card 1: forgot -> it comes back at the end; the others: good
  await expect(page.getByTestId("card-front")).toHaveText("قانون نيوتن الثاني");
  await page.getByRole("button", { name: "اقلب البطاقة" }).click();
  await expect(page.getByTestId("card-back")).toHaveText("F = m × a");
  await expect(page.getByRole("button", { name: /جيد\s*غدًا/ })).toBeVisible(); // next-interval labels
  await page.getByRole("button", { name: /نسيت/ }).click();
  for (const front of ["وحدة القوة", "تاريخ اندلاع الثورة"]) {
    await expect(page.getByTestId("card-front")).toHaveText(front);
    await page.getByRole("button", { name: "اقلب البطاقة" }).click();
    await page.getByRole("button", { name: /جيد/ }).click();
  }
  await expect(page.getByTestId("card-front")).toHaveText("قانون نيوتن الثاني"); // the forgotten one, again
  await page.getByRole("button", { name: "اقلب البطاقة" }).click();
  await page.getByRole("button", { name: /جيد/ }).click();
  await expect(page.getByRole("status")).toContainText("راجعت 4 بطاقة");

  // nothing more today: the reviewed cards are scheduled for later
  await page.goto(classUrl);
  await expect(page.getByText("لا شيء اليوم، أحسنت")).toBeVisible();
});
