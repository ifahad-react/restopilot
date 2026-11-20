# Technology Stack — التقنيات المعتمدة

> هذا الملف هو المرجع الرسمي للتقنيات المعتمدة في المشروع. أي تقنية خارج هذا الجدول تحتاج موافقة صريحة قبل استخدامها.
> This file is the source of truth for the project's technology choices. Anything outside this table needs explicit approval.

## Technology Stack

| المجال (Area)    | التقنية (Technology)  |
| ---------------- | --------------------- |
| Frontend         | Next.js + React       |
| Language         | TypeScript            |
| Styling          | Tailwind CSS          |
| UI Components    | shadcn/ui             |
| State Management | Zustand               |
| Server State     | TanStack Query        |
| Forms            | React Hook Form + Zod |
| Backend          | NestJS                |
| Runtime          | Node.js               |
| API              | REST API              |
| Database         | PostgreSQL            |
| ORM              | Prisma                |
| Cache            | Redis                 |
| Background Jobs  | BullMQ                |
| Real-time        | Socket.IO             |
| Authentication   | Better Auth           |
| Charts           | Recharts              |
| File Storage     | S3-compatible storage |
| Testing          | Vitest + Playwright   |
| Deployment       | Docker                |
| CI/CD            | GitHub Actions        |

## ممنوع (Not allowed)

- لا .NET ولا C# ولا ASP.NET ولا Entity Framework ولا MVC. المشروع كامل TypeScript.
- No .NET / C# / ASP.NET / Entity Framework / MVC. The whole codebase is TypeScript.

## قواعد المعمارية (Architecture rules)

### عام (General)

1. **Modular monolith**: الباك إند تطبيق NestJS واحد مقسّم لوحدات (modules) بحدود واضحة. لا microservices في البداية؛ نفصل خدمة فقط عند وجود حاجة حقيقية.
2. **Frontend و Backend قابلين للنشر بشكل مستقل** (`apps/web` و `apps/api` لكل واحد Dockerfile خاص).
3. **منطق العمل (business logic) في الباك إند فقط.** الواجهة تعرض وتجمع المدخلات؛ الحسابات المالية والضريبة والمخزون تتم في الـ API.
4. **لا أسرار (secrets) في الواجهة.** فقط المتغيرات التي تبدأ بـ `NEXT_PUBLIC_` تصل للمتصفح، ولا تحتوي أسرار.
5. **اختبارات للعمليات الحرجة** (الدفع، الفواتير، المخزون، الصلاحيات، المزامنة).
6. **ميزات جاهزة للإنتاج، لا نماذج شكلية (mockups).**

### الواجهة (Frontend)

- Next.js App Router، TypeScript strict، Tailwind CSS، shadcn/ui، Zustand، TanStack Query، React Hook Form + Zod، Recharts.
- عربي كامل RTL وإنجليزي LTR، ومتجاوب مع كل الشاشات.

### الباك إند (Backend)

- NestJS modular monolith، REST، Prisma + PostgreSQL، Redis، BullMQ، Socket.IO.
- Better Auth للمصادقة، RBAC بصلاحيات دقيقة على مستوى المستأجر (tenant) والفرع (branch).
- Rate limiting، Audit logs.

### قاعدة البيانات (Database)

- Multi-tenant مع عزل المستأجر والفرع (`tenantId` / `branchId` على كل سجل تشغيلي).
- Transactions لكل العمليات المالية والمخزنية.
- Indexing مدروس، Concurrency control (optimistic locking عبر عمود `version`)، و Prisma migrations.
- المبالغ تُخزّن كأعداد صحيحة بالهللة (minor units) وليس float.

### نقطة البيع (POS)

- واجهة مناسبة للمس (touch-friendly).
- **Offline-first حقيقي**: إنشاء الطلبات والمدفوعات والفواتير بدون إنترنت (IndexedDB) ثم مزامنتها لاحقاً (background sync) مع حل التعارضات. ليس مجرد عرض مخزّن للقراءة فقط.
- المعرّفات تُولَّد في الجهاز (UUIDv7) وكل عملية كتابة تحمل `Idempotency-Key` حتى لا تتكرر عند إعادة الإرسال.
- باركود، طابعات ESC/POS، درج النقد.

### السعودية (Saudi)

- ZATCA Phase 2 (الفوترة الإلكترونية)، ضريبة القيمة المضافة (VAT).
- مدى / Visa / MasterCard / Apple Pay عبر بوابات الدفع.
- فواتير عربي/إنجليزي، العملة SAR، المنطقة الزمنية `Asia/Riyadh`.

### البنية التحتية (Infrastructure)

- Docker / Docker Compose، Linux، Nginx، S3-compatible storage.
- GitHub Actions CI/CD، بيئات dev / staging / prod.
- نسخ احتياطي (backups)، مراقبة (monitoring)، structured logging.
