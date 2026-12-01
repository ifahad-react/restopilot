import type { Plural } from '../format';

const ar = {
  app: { name: 'ريستو بايلوت', tagline: 'نظام إدارة المطاعم والكاشير' },
  common: {
    loading: 'جارٍ التحميل…',
    save: 'حفظ',
    cancel: 'إلغاء',
    retry: 'إعادة المحاولة',
    signOut: 'تسجيل الخروج',
    language: 'اللغة',
    offline: 'أنت غير متصل بالإنترنت. سيتم حفظ العمليات ومزامنتها تلقائياً.',
    pendingSync: { other: '{n} عملية بانتظار المزامنة' } as Plural,
    error: 'حدث خطأ غير متوقع',
  },
  auth: {
    loginTitle: 'تسجيل الدخول',
    loginSubtitle: 'ادخل إلى لوحة تحكم منشأتك',
    registerTitle: 'إنشاء حساب',
    registerSubtitle: 'ابدأ بإدارة مطعمك في دقائق',
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    login: 'دخول',
    register: 'إنشاء الحساب',
    noAccount: 'ليس لديك حساب؟',
    haveAccount: 'لديك حساب بالفعل؟',
    invalidCredentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
    validation: {
      name: 'الاسم مطلوب',
      email: 'أدخل بريداً إلكترونياً صحيحاً',
      password: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل',
    },
  },
  onboarding: {
    title: 'أنشئ منشأتك',
    subtitle: 'معلومات أساسية عن مطعمك وفرعك الأول',
    nameAr: 'اسم المنشأة (عربي)',
    nameEn: 'اسم المنشأة (إنجليزي)',
    slug: 'المعرّف في الرابط',
    slugHint: 'أحرف إنجليزية صغيرة وأرقام وشرطات، مثل: my-restaurant',
    vatNumber: 'الرقم الضريبي (اختياري)',
    branchName: 'اسم الفرع الأول',
    branchCode: 'رمز الفرع',
    submit: 'إنشاء المنشأة',
    slugTaken: 'هذا المعرّف مستخدم، اختر معرّفاً آخر',
    validation: {
      required: 'هذا الحقل مطلوب',
      slug: 'المعرّف غير صالح',
      vat: 'الرقم الضريبي يجب أن يكون 15 رقماً يبدأ وينتهي بالرقم 3',
    },
  },
  dashboard: {
    title: 'لوحة التحكم',
    welcome: 'أهلاً {name}',
    business: 'المنشأة',
    branches: 'الفروع',
    activeBranch: 'الفرع النشط',
    allBranches: 'كل الفروع',
    noBranches: 'لا توجد فروع',
    active: 'نشط',
    inactive: 'غير نشط',
    owner: 'مالك',
  },
};

export type Dictionary = typeof ar;
export default ar;
