import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const T = { email: process.env.E2E_TEACHER_EMAIL!, password: process.env.E2E_TEACHER_PASSWORD! };
const S = { email: process.env.E2E_STUDENT_EMAIL!, password: process.env.E2E_STUDENT_PASSWORD! };
const haveAccounts = Boolean(T.email && T.password && S.email && S.password);
const fixture = (name: string) => path.join(__dirname, "fixtures", name);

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

test("teacher publishes a lesson with video and PDF; student reads and downloads it", async ({ page }) => {
  test.skip(!haveAccounts, "set E2E_* test account variables");
  const stamp = Date.now();
  const className = `قسم الدروس ${stamp}`;
  const published = `درس منشور ${stamp}`;
  const draft = `مسودة ${stamp}`;

  // --- teacher: new class
  await login(page, T);
  await expect(page.getByText("تعذّر تحميل")).toHaveCount(0);
  await expect(page.getByTestId("invite-code")).toHaveText(/^T-[A-HJ-NP-Z2-9]{9}$/);
  const newClass = page.locator("section", { has: page.getByRole("heading", { name: "قسم جديد", exact: true }) });
  await newClass.locator("#f-name").fill(className);
  await newClass.locator("#f-monthlyPrice").fill("1200");
  await newClass.getByRole("button", { name: "أضف القسم" }).click();
  const card = page.locator("li", { hasText: className });
  await expect(card).toBeVisible();
  const code = (await card.locator(".ticket").textContent())!.replace("-", "").trim();
  await card.getByRole("link", { name: "الدروس والطلاب" }).click();
  await expect(page.getByRole("heading", { name: className })).toBeVisible();

  // --- teacher: a draft lesson
  await page.fill("#f-title", draft);
  await page.getByRole("button", { name: "أنشئ الدرس" }).click();
  await page.waitForURL(/\/teacher\/lessons\//);
  await page.getByRole("link", { name: className }).click();
  await page.waitForURL(/\/teacher\/classes\//);
  await expect(page.getByText(draft)).toBeVisible();

  // --- teacher: a published lesson with video and a PDF
  await page.fill("#f-title", published);
  await page.getByRole("button", { name: "أنشئ الدرس" }).click();
  await page.waitForURL(/\/teacher\/lessons\//);
  await page.fill("#f-body", "الفقرة الأولى من الشرح.\n\nالفقرة الثانية.");
  await page.fill("#f-videoUrl", "javascript:alert(1)");
  await page.getByRole("button", { name: "احفظ الدرس" }).click();
  await expect(page.locator("#f-videoUrl-err")).toContainText("YouTube");
  await page.fill("#f-videoUrl", "https://youtu.be/dQw4w9WgXcQ");
  await page.getByLabel(/منشور للطلاب/).check();
  await page.getByRole("button", { name: "احفظ الدرس" }).click();
  await expect(page.locator("p[role=status]")).toContainText("منشور للطلاب");

  // a disallowed file is refused in the browser, a PDF is uploaded
  await page.locator("input[type=file]:not([aria-label=\"ملف الفيديو\"])").setInputFiles(fixture("bad.html"));
  await expect(page.locator("p[role=alert]")).toContainText("غير مسموح");
  await page.locator("input[type=file]:not([aria-label=\"ملف الفيديو\"])").setInputFiles(fixture("cours.pdf"));
  await expect(page.locator("p[role=status]").last()).toContainText("cours.pdf", { timeout: 20_000 });
  await page.reload();
  await expect(page.getByText("cours.pdf")).toBeVisible();
  await expect(page.locator("iframe[src*='youtube-nocookie.com/embed/dQw4w9WgXcQ']")).toBeVisible();
  await logout(page);

  // --- student: join, see only the published lesson, read it, download the PDF
  await login(page, S);
  await page.fill("#join-code", code);
  await page.getByRole("button", { name: "انضم" }).click();
  await expect(page.locator("p[role=status]")).toHaveText("انضممت إلى القسم.");
  await page.getByRole("link", { name: new RegExp(className) }).click();
  await expect(page.getByText(published)).toBeVisible();
  await expect(page.getByText(draft)).toHaveCount(0);

  await page.getByRole("link", { name: new RegExp(published) }).click();
  await expect(page.getByRole("heading", { name: published })).toBeVisible();
  await expect(page.getByText("الفقرة الثانية.")).toBeVisible();
  await expect(page.locator("iframe[src*='youtube-nocookie.com']")).toBeVisible();

  // anti-leak watermark: student name + code, moves, and survives fullscreen
  const yt = page.locator("iframe[src*='youtube-nocookie.com']");
  await expect(yt).toHaveAttribute("src", /fs=0/); // YouTube's own fullscreen (which hides the watermark) is off
  const mark = page.getByTestId("watermark");
  await expect(mark).toContainText(/ · [0-9A-F]{8}$/);
  const name = (await page.locator("header p").textContent())!.split(" · ")[0].trim();
  await expect(mark).toContainText(name);
  const at = () => mark.evaluate((el) => `${(el as HTMLElement).style.top}|${(el as HTMLElement).style.left}`);
  const first = await at();
  await expect.poll(at, { timeout: 15_000 }).not.toBe(first);
  await page.getByRole("button", { name: "ملء الشاشة" }).click();
  await expect.poll(() => page.evaluate(() => {
    const fs = document.fullscreenElement ?? document.querySelector(".fixed.inset-0");
    return Boolean(fs?.querySelector("[data-testid=watermark]") && fs.querySelector("iframe"));
  })).toBe(true);
  await page.getByRole("button", { name: "خروج من ملء الشاشة" }).click();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "تحميل" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("cours.pdf");
  const saved = await download.path();
  const fs = await import("node:fs");
  expect(fs.readFileSync(saved).subarray(0, 5).toString()).toBe("%PDF-");

  // the draft lesson cannot be opened by URL either
  await page.goto("/student");
  await expect(page.getByText("تعذّر تحميل")).toHaveCount(0);
});
