# تفعيل إصلاحات الدخول والاشتراك

نفّذ الخطوات **بهذا الترتيب**.

## 1. قاعدة البيانات
Supabase ← SQL Editor: الصق محتوى `supabase/migrations/20261229000019_fix_subscription_payments.sql` واضغط Run (مرة واحدة).

## 2. انشر الموقع
```bash
cd web && npm ci && npm run cf:deploy
```

## 3. عناوين الموقع
Supabase ← Authentication ← URL Configuration:
- **Site URL**: `https://academy-platform.yahiaabdou199.workers.dev` (بدون `/` في الآخر)
- **Redirect URLs**: أضف `https://academy-platform.yahiaabdou199.workers.dev/**`

إذا غيّرت عنوان الموقع لاحقًا، غيّره هنا وفي `web/.env.production` و`web/wrangler.jsonc`.

## 4. رسائل البريد (بعد النشر، لا قبله)
Supabase ← Authentication ← Email Templates:
- **Confirm signup**: الصق `supabase/templates/confirm-signup.html`
- **Reset password**: الصق `supabase/templates/reset-password.html`

بدون هذه الخطوة تبقى روابط استرجاع كلمة السر مرتبطة بالجهاز والمتصفح اللذين طُلبت منهما.

## 5. خادم البريد (SMTP)
خدمة البريد الافتراضية في Supabase للتجربة فقط: ترسل عددًا قليلًا من الرسائل في الساعة، ولعناوين أعضاء فريق المشروع فقط. إذا لم تضبط SMTP خاصًا (مثل Brevo) في Authentication ← Emails ← SMTP Settings، فلن تصل رسائل التأكيد إلى الطلاب.

## 6. جرّب
أنشئ حسابًا جديدًا من الحاسوب وافتح رسالة التأكيد من الهاتف: يجب أن تدخل مباشرة بعد الضغط على «فعّل حسابي».
