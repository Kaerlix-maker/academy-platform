# تفعيل رفع الفيديو (يوم الإطلاق) — حوالي 30 دقيقة

الكود جاهز ومختبر. التفعيل = إنشاء مخزن R2 ووضع 4 أسرار في Cloudflare.

## 1. تفعيل R2 (Cloudflare)
Dashboard → R2 Object Storage → Purchase / Enable (بطاقة أو PayPal للتحقق فقط؛ أول 10 GB مجانية).

## 2. إنشاء المخزن
R2 → Create bucket → الاسم: `yahia-videos` → Location: Automatic → Create.

## 3. CORS (ليرفع المتصفح مباشرة ويقرأ ETag)
Bucket → Settings → CORS policy → Edit → الصق:
```json
[
  {
    "AllowedOrigins": ["https://academy-platform.yahiaabdou199.workers.dev"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```
(أضف النطاق الخاص لاحقًا إن اشترينا واحدًا.)

## 4. مفتاح API
R2 → Manage R2 API Tokens → Create API token → Permissions: **Object Read & Write** →
Specify bucket: `yahia-videos` → Create. احفظ: Access Key ID، Secret Access Key، وعنوان S3 endpoint
(`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`).

## 5. الأسرار في الـ Worker
Workers & Pages → academy-platform → Settings → Variables and Secrets → Add (النوع **Secret**):
| Name | Value |
|---|---|
| `R2_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_BUCKET` | `yahia-videos` |
| `R2_ACCESS_KEY_ID` | … |
| `R2_SECRET_ACCESS_KEY` | … |
ثم Deploy (أو أي push).

## 6. التحقق
- لوحة الإدارة → الفيديو: يجب أن تظهر «رفع الفيديو مفعّل».
- اختبار الدخان على R2 الحقيقي (يتحقق أيضًا أن الروابط المزورة والمنتهية تُرفض):
  `R2_TEST=1 R2_TEST_STRICT=1 R2_TEST_ENDPOINT=… R2_TEST_BUCKET=yahia-videos R2_TEST_KEY=… R2_TEST_SECRET=… npx vitest run tests/integration`
- الاختبار الكامل في المتصفح: `VIDEO_E2E=1 E2E_BASE_URL=https://academy-platform.yahiaabdou199.workers.dev npx playwright test video`

## السقف
السقف الكلي الافتراضي 9 GB (مجاني). ارفعه من لوحة الإدارة → الفيديو فقط حين يغطي الدخل التكلفة
(~0.015$ لكل GB شهريًا؛ المشاهدة مجانية).
