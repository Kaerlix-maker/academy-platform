# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - main [ref=e2]:
    - link "Yahia Academy - يحيى أكاديمي" [ref=e4] [cursor=pointer]:
      - /url: /
      - generic [ref=e5]: يحيى
      - generic [ref=e6]: Yahia Academy
    - generic [ref=e8]:
      - heading "تسجيل الدخول" [level=1] [ref=e9]
      - alert [ref=e10]: حدث خطأ غير متوقع. أعد المحاولة بعد قليل
      - generic [ref=e11]:
        - generic [ref=e12]: البريد الإلكتروني
        - textbox "البريد الإلكتروني" [ref=e13]: teacher.test@kaerlix.dz
      - generic [ref=e14]:
        - generic [ref=e15]: كلمة السر
        - textbox "كلمة السر" [ref=e16]
      - button "دخول" [ref=e17]
      - generic [ref=e18]:
        - link "نسيت كلمة السر؟" [ref=e19] [cursor=pointer]:
          - /url: /forgot-password
        - link "ليس لديك حساب؟ أنشئ حسابًا" [ref=e20] [cursor=pointer]:
          - /url: /signup
  - alert [ref=e21]
```