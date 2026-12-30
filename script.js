// ==========================================================
// أكاديمية السباحة — script.js (مشترك لكل الصفحات)
// يعتمد على Supabase Auth: لا كلمات سر في الجدول ولا localStorage للدخول.
// ==========================================================

// ---------- 1) الإعدادات ----------
const SUPABASE_URL = 'https://rtoxvtyixqmgsyjqwiqf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_LJeF9wcjvYQMMGVIOIJjSQ_2nDjZ5zX'; // مفتاح عام (آمن طالما RLS مفعّل)
// الدخول برقم الهاتف: بنحوله لإيميل داخلي ثابت لأن Supabase مش بيدعم هاتف+كلمة سر بدون SMS.
// الإيميل ده مش بيتبعتله أي رسائل (تأكيد الإيميل لازم يكون مقفول من إعدادات Supabase).
const PHONE_EMAIL_DOMAIN = 'students.swimacademy-app.com';

// رقم واتساب الأكاديمية بالصيغة الدولية بدون + وبدون مسافات (غيّره لرقمكم الحقيقي)
let WHATSAPP_NUMBER = '';   // بيتحمّل من قاعدة البيانات (step39)

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'swim-auth' } });   // نفس المفتاح في المواقع التلاتة: دخول واحد يفتح كل حاجة

// ---------- الحماية من البوتات (Cloudflare Turnstile) ----------
// حط هنا الـ Site Key من Cloudflare (مفتاح عام، مش سر). فاضي = الحماية مقفولة في الصفحة دي.
// الـ Secret Key مكانه Supabase بس: Authentication > Attack Protection. متحطوش هنا ولا تبعتوه لحد.
const TURNSTILE_SITE_KEY = '0x4AAAAAAGzxig4APOxq5cPK';
const CAPTCHA_ON = !!TURNSTILE_SITE_KEY;
let captchaWidget = null;

function initCaptcha(id) {
    const box = document.getElementById(id);
    if (!box || !CAPTCHA_ON) return;
    const render = () => {
        if (!window.turnstile || captchaWidget !== null) return;
        captchaWidget = window.turnstile.render(box, {
            sitekey: TURNSTILE_SITE_KEY, theme: 'dark', language: 'ar', size: 'flexible',
            callback: () => {},
            'expired-callback': () => {},
            'error-callback': () => {},
        });
    };
    if (window.turnstile) { render(); return; }
    window.addEventListener('load', render);
    const t = setInterval(() => { if (window.turnstile) { clearInterval(t); render(); } }, 300);
    setTimeout(() => clearInterval(t), 20000);
}

const captchaToken = () => (CAPTCHA_ON && captchaWidget !== null && window.turnstile)
    ? (window.turnstile.getResponse(captchaWidget) || null) : null;

async function waitForCaptchaToken(ms = 15000) {
    if (!CAPTCHA_ON) return null;
    for (let w = 0; w <= ms; w += 200) {
        const t = captchaToken();
        if (t) return t;
        await new Promise(r => setTimeout(r, 200));
    }
    return null;
}

const resetCaptcha = () => {
    if (captchaWidget !== null && window.turnstile) window.turnstile.reset(captchaWidget);
};
const isCaptchaError = e => /captcha/i.test((e && (e.message || e.code)) || '');
const CAPTCHA_MSG = 'فشل التحقق الأمني. حدّث الصفحة وحاول تاني.';

// ---------- 2) أدوات مساعدة ----------
const PHONE_REGEX = /^(010|011|012|015)\d{8}$/;

// يحول الأرقام العربية/الفارسية لإنجليزية ويشيل أي مسافات أو رموز
function normalizePhone(value) {
    return String(value || '')
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
        .replace(/\D/g, '');
}
const phoneToEmail = phone => `${phone}@${PHONE_EMAIL_DOMAIN}`;

// ---------- بوابة الموظفين: بعد الدخول من صفحة الطلاب، الموظف بيتحوّل لصفحة "منصاتي" ----------
// الروابط نسبية (المواقع التلاتة على نفس الدومين). لو غيّرت أسماء الريبوهات أو الدومين عدّلهم هنا.
const ADMIN_URL = '../staff/';
const SCAN_URL = '../scan/';
const STAFF_PLATFORMS = {       // كل رتبة تدخل أنهي منصات
    founder: ['admin', 'scan'], deputy: ['admin', 'scan'], general_supervisor: ['admin', 'scan'],
    coach: ['admin'], receptionist: ['scan'],
};
const STAFF_ROLE_AR = { founder: 'مؤسس', deputy: 'نائب', general_supervisor: 'مشرف عام', coach: 'مدرب', receptionist: 'استقبال' };
function goTo(url) { window.location.href = url; }
// صف الموظف بتاع الحساب الحالي (RLS بيرجّعه للموظف نفسه بس، فالطالب بيطلعله null)
async function getStaffInfo(uid) {
    const { data, error } = await db.from('staff').select('name, role, is_active').eq('id', uid).maybeSingle();
    if (error) { console.error('staff lookup error:', error); return null; }
    return data;
}
const countWords = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;

// ---------- جلسة الطالب: شهر من آخر دخول (الموظفين ليهم قواعد تانية، فبنشيل العلامة عند دخولهم) ----------
const STUDENT_SESSION_MS = 30 * 24 * 3600 * 1000;
const LOGIN_AT_KEY = 'swim-student-login-at';
function markStudentLogin() { try { localStorage.setItem(LOGIN_AT_KEY, String(Date.now())); } catch (_) {} }
function clearStudentLogin() { try { localStorage.removeItem(LOGIN_AT_KEY); } catch (_) {} }
function studentSessionExpired() {
    try { const t = Number(localStorage.getItem(LOGIN_AT_KEY)); return !!t && Date.now() - t > STUDENT_SESSION_MS; } catch (_) { return false; }
}
async function getSession() {
    const { data } = await db.auth.getSession();
    if (data.session && studentSessionExpired()) { clearStudentLogin(); await db.auth.signOut(); return null; }
    return data.session;
}

// حالة حسابي كطالب: pending | approved | promoted | none (موظف). لو الدالة مش موجودة (step27 ما اتنفذش) مبنقفلش على حد.
async function getStudentStatus() {
    const { data, error } = await db.rpc('my_student_status');
    if (error) { console.error('student status error (step27 اتنفذ؟):', error); return 'approved'; }
    return data;
}
const PENDING_MSG = 'طلب تسجيلك لسه قيد المراجعة. هنتواصل معاك أول ما الإدارة توافق وبعدها تقدر تدخل.';

async function logout() {
    try { sessionStorage.removeItem('qrShown'); } catch (_) {}
    clearStudentLogin();
    await db.auth.signOut();
    window.location.href = 'index.html';
}


// ---------- أدوات الإدخال: أرقام عربي -> إنجليزي، وعين كلمة السر ----------
function toEnglishDigits(value) {
    return String(value || '')
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
}

document.addEventListener('DOMContentLoaded', () => {
    // السن والهواتف: أي رقم عربي يتحول لإنجليزي فوراً وأي حرف غير رقم يتشال
    const numericFields = { studentAge: 2, studentPhone: 11, parentPhone: 11 };
    Object.entries(numericFields).forEach(([id, max]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.setAttribute('inputmode', 'numeric');
        el.addEventListener('input', () => {
            el.value = toEnglishDigits(el.value).replace(/\D/g, '').slice(0, max);
        });
    });
    // خانة الدخول: رقم الهاتف (الطالب) أو الإيميل (الموظف). بنحوّل الأرقام العربي بس، ومنمسحش حروف ومنحدّدش طول.
    const loginId = document.getElementById('loginPhone');
    if (loginId) loginId.addEventListener('input', () => {
        const fixed = toEnglishDigits(loginId.value);
        if (fixed !== loginId.value) loginId.value = fixed;
    });

    // عين إظهار/إخفاء كلمة السر لكل حقول الباسورد
    document.querySelectorAll('input[type="password"]').forEach(input => {
        const wrap = document.createElement('div');
        wrap.className = 'relative';
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);
        input.classList.add('pl-12');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'إظهار كلمة السر');
        btn.className = 'absolute inset-y-0 left-0 px-4 text-slate-400 hover:text-sky-400 transition';
        btn.innerHTML = '<i class="fa-solid fa-eye"></i>';
        btn.addEventListener('click', () => {
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            btn.innerHTML = `<i class="fa-solid ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
            btn.setAttribute('aria-label', show ? 'إخفاء كلمة السر' : 'إظهار كلمة السر');
        });
        wrap.appendChild(btn);
    });
});

// ---------- 3) زر الدخول / الملف الشخصي في الشريط العلوي ----------
document.addEventListener('DOMContentLoaded', async () => {
    const loginBtn = document.getElementById('login-btn');
    const profileBtn = document.getElementById('profile-btn');
    if (!loginBtn && !profileBtn) return;
    const session = await getSession();
    if (loginBtn) loginBtn.classList.toggle('hidden', !!session);
    if (profileBtn) profileBtn.classList.toggle('hidden', !session);
    if (profileBtn && session) {                    // الموظف: الزر بيودّيه لصفحة منصاته مش لملف الطالب
        const st = await getStaffInfo(session.user.id);
        if (st && st.is_active) { profileBtn.href = 'portal.html'; profileBtn.textContent = 'منصاتي'; }
    }
});

// ---------- 4) صفحة التسجيل ----------
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('registerForm');
    if (!form) return;

    const $ = id => document.getElementById(id);
    const passwordInput = $('password');
    const confirmInput = $('confirmPassword');

    // شريط قوة كلمة السر
    const segs = [1, 2, 3, 4, 5].map(i => $('seg' + i));
    const strengthText = $('passwordStrengthText');
    const levels = [
        null,
        { n: 1, color: 'bg-red-500',    text: 'ضعيفة جداً', cls: 'text-red-500' },
        { n: 2, color: 'bg-red-500',    text: 'ضعيفة',      cls: 'text-red-500' },
        { n: 3, color: 'bg-yellow-500', text: 'متوسطة',     cls: 'text-yellow-500' },
        { n: 4, color: 'bg-sky-500',    text: 'قوية',       cls: 'text-sky-400' },
        { n: 5, color: 'bg-green-500',  text: 'قوية جداً',  cls: 'text-green-500' }
    ];
    passwordInput.addEventListener('input', () => {
        const v = passwordInput.value;
        let score = 0;
        if (v.length >= 8) score++;
        if (/[A-Z]/.test(v)) score++;
        if (/[a-z]/.test(v)) score++;
        if (/[0-9]/.test(v)) score++;
        if (/[^A-Za-z0-9]/.test(v)) score++;

        segs.forEach(s => { s.className = 'flex-1 bg-slate-700 rounded-full'; });
        if (!v) {
            strengthText.textContent = 'قوة كلمة السر';
            strengthText.className = 'text-xs mt-1 text-slate-500';
            return;
        }
        const lvl = levels[Math.max(score, 1)];
        segs.slice(0, lvl.n).forEach(s => { s.className = `flex-1 ${lvl.color} rounded-full`; });
        strengthText.textContent = lvl.text;
        strengthText.className = `text-xs mt-1 font-bold ${lvl.cls}`;
    });

    // ---- عرض الأخطاء تحت كل حقل ----
    const fieldIds = ['studentName','studentPhone','studentAge','studentGender','parentName','parentPhone','password','confirmPassword'];
    const errTarget = el => (el.parentElement && el.parentElement.classList.contains('relative')) ? el.parentElement : el;

    function clearFieldError(el) {
        const t = errTarget(el);
        const next = t.nextElementSibling;
        if (next && next.classList.contains('field-error')) next.remove();
        el.classList.remove('border-red-500');
        el.classList.add('border-slate-600');
    }
    function showFieldError(el, msg) {
        clearFieldError(el);
        el.classList.remove('border-slate-600');
        el.classList.add('border-red-500');
        const p = document.createElement('p');
        p.className = 'field-error text-sm text-red-400 mt-1.5';
        p.textContent = msg;
        errTarget(el).insertAdjacentElement('afterend', p);
    }
    fieldIds.forEach(id => {
        const el = $(id);
        el.addEventListener('input', () => clearFieldError(el));
        el.addEventListener('change', () => clearFieldError(el));
    });

    // صندوق خطأ عام فوق زر الإرسال (للأخطاء القادمة من السيرفر)
    const submitBtn = form.querySelector('button[type="submit"]');
    const banner = document.createElement('div');
    banner.className = 'hidden mb-4 rounded-xl border border-red-800 bg-red-900/20 p-4 text-sm';
    submitBtn.insertAdjacentElement('beforebegin', banner);
    function showBanner(msg) {
        banner.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'text-red-300 font-semibold';
        p.textContent = msg;
        banner.appendChild(p);
        banner.classList.remove('hidden');
        banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // ترجمة أخطاء Supabase لرسالة مفهومة + الحقل المسبب (لو معروف)
    function explainSignupError(error) {
        const m = (error.message || '').toLowerCase();
        const code = (error.code || '').toLowerCase();
        if (code === 'user_already_exists' || m.includes('already registered') || m.includes('already been registered'))
            return { field: 'studentPhone', msg: 'رقم الطالب ده مسجل بالفعل. جرب تسجيل الدخول.' };
        if (m.includes('database error'))
            return { msg: 'تعذر إنشاء الحساب. تأكد إن اسم الطالب واسم ولي الأمر ثلاثيين ومختلفين، ورقم الطالب غير رقم ولي الأمر، والسن بين 4 و60. ولو المشكلة مستمرة تواصل مع الأكاديمية.' };
        if (code === 'signup_disabled' || m.includes('signups not allowed') || m.includes('signup is disabled'))
            return { msg: 'التسجيل غير متاح حالياً. حاول مرة تانية بعد شوية أو تواصل مع الأكاديمية.' };
        if (code === 'email_provider_disabled' || m.includes('email logins are disabled') || m.includes('provider is disabled'))
            return { msg: 'التسجيل غير متاح حالياً. حاول مرة تانية بعد شوية أو تواصل مع الأكاديمية.' };
        if (code === 'weak_password' || m.includes('password'))
            return { field: 'password', msg: 'كلمة السر ضعيفة. اختار كلمة سر أقوى.' };
        if (code.includes('rate_limit') || error.status === 429 || m.includes('rate limit'))
            return { msg: 'محاولات كتير في وقت قصير. استنى دقيقة وجرّب تاني.' };
        if (m.includes('failed to fetch') || m.includes('network'))
            return { msg: 'مفيش اتصال بالإنترنت أو بالسيرفر. تأكد من الاتصال وجرّب تاني.' };
        if (m.includes('invalid') && m.includes('email'))
            return { msg: 'تعذر تكوين الحساب من رقم الهاتف (إعداد داخلي في الموقع).' };
        return { msg: 'حصل خطأ غير متوقع أثناء إنشاء الحساب. حاول مرة تانية.' };
    }

    form.addEventListener('submit', async e => {
        e.preventDefault();
        banner.classList.add('hidden');
        fieldIds.forEach(id => clearFieldError($(id)));

        const name = $('studentName').value.trim();
        const phone = normalizePhone($('studentPhone').value);
        const parentName = $('parentName').value.trim();
        const parentPhone = normalizePhone($('parentPhone').value);
        const age = parseInt($('studentAge').value, 10);
        const gender = $('studentGender').value;
        const password = passwordInput.value;
        const norm = t => t.replace(/\s+/g, ' ').trim().toLowerCase();

        // نجمع كل الأخطاء مرة واحدة عشان تشوفها كلها
        const errors = [];
        const add = (id, msg) => errors.push([id, msg]);

        if (countWords(name) < 3) add('studentName', 'اكتب اسم الطالب ثلاثي على الأقل (3 كلمات).');
        if (!phone) add('studentPhone', 'اكتب رقم هاتف الطالب.');
        else if (!PHONE_REGEX.test(phone)) add('studentPhone', 'الرقم لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
        if (!(age >= 4 && age <= 60)) add('studentAge', 'السن لازم يكون بين 4 و 60 سنة.');
        if (!gender) add('studentGender', 'اختر النوع.');

        if (countWords(parentName) < 3) add('parentName', 'اكتب اسم ولي الأمر ثلاثي على الأقل (3 كلمات).');
        else if (norm(name) === norm(parentName)) add('parentName', 'اسم ولي الأمر مطابق تماماً لاسم الطالب. اكتب اسم ولي الأمر الصحيح (مثلاً الاسم الثاني والثالث للطالب + اسم جده).');
        if (!parentPhone) add('parentPhone', 'اكتب رقم هاتف ولي الأمر.');
        else if (!PHONE_REGEX.test(parentPhone)) add('parentPhone', 'الرقم لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
        else if (phone && phone === parentPhone) add('parentPhone', 'رقم ولي الأمر هو نفس رقم الطالب. لازم يكون رقم مختلف.');

        if (password.length < 8) add('password', 'كلمة السر لازم تكون 8 حروف على الأقل.');
        else if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) add('password', 'كلمة السر لازم يكون فيها حرف كبير وحرف صغير ورقم ورمز.');
        if (!confirmInput.value) add('confirmPassword', 'أعد كتابة كلمة السر.');
        else if (password !== confirmInput.value) add('confirmPassword', 'كلمتا السر غير متطابقتين.');

        if (errors.length) {
            errors.forEach(([id, msg]) => showFieldError($(id), msg));
            const first = $(errors[0][0]);
            first.scrollIntoView({ behavior: 'smooth', block: 'center' });
            first.focus({ preventScroll: true });
            return;
        }

        if (!$('privacyAgree').checked) { showBanner('لازم توافق على سياسة الخصوصية الأول.'); $('privacyAgree').focus(); return; }

        const captchaToken = await waitForCaptchaToken();
        if (CAPTCHA_ON && !captchaToken) { showBanner('التحقق الأمني لسه بيحمّل. استنى ثانيتين وجرب تاني.'); return; }

        submitBtn.disabled = true;
        const { data, error } = await db.auth.signUp({
            email: phoneToEmail(phone),
            password,
            options: {
                data: { privacy_accepted_at: new Date().toISOString(), name, phone, parent_name: parentName, parent_phone: parentPhone, age, gender },
                captchaToken
            }
        });
        submitBtn.disabled = false;

        if (error) {
            console.error('signUp error:', error);
            resetCaptcha();
            if (isCaptchaError(error)) { showBanner(CAPTCHA_MSG); return; }
            const { field, msg } = explainSignupError(error);
            if (field) showFieldError($(field), msg);
            showBanner(msg);
            return;
        }
        if (!data.session) {
            // يحصل لو تأكيد الإيميل لسه مفعّل في Supabase
            console.warn('signUp returned no session (email confirmation may be enabled)');
            showBanner('تم إنشاء حسابك. جرب تسجيل الدخول الآن.');
            return;
        }
        if ((await getStudentStatus()) === 'pending') {          // لازم الإدارة توافق قبل ما يدخل
            await db.auth.signOut();
            form.replaceChildren();
            const done = document.createElement('div');
            done.style.cssText = 'text-align:center;padding:2rem 1rem';
            const ic = document.createElement('div'); ic.style.cssText = 'font-size:3rem'; ic.textContent = '✅';
            const h = document.createElement('h2'); h.style.cssText = 'font-size:1.5rem;font-weight:900;margin:.75rem 0 .5rem'; h.textContent = 'تم استلام طلبك';
            const p = document.createElement('p'); p.style.cssText = 'color:#8ea6b6;line-height:1.8'; p.textContent = 'هنراجع بياناتك وهنتواصل معاك أول ما الإدارة توافق. بعدها تقدر تدخل برقم هاتفك وكلمة السر اللي اخترتها.';
            done.append(ic, h, p); form.append(done);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }
        markStudentLogin();
        window.location.href = 'profile.html';
    });
});

// ---------- 5) صفحة الدخول ----------
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('loginForm');
    if (!form) return;

    form.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = form.querySelector('button[type="submit"]');
        const raw = document.getElementById('loginPhone').value.trim();
        const isEmail = raw.includes('@');                  // الموظف ممكن يدخل بإيميل، والطالب برقم الهاتف
        const phone = isEmail ? '' : normalizePhone(raw);
        const password = document.getElementById('loginPassword').value;

        if (!isEmail && !PHONE_REGEX.test(phone)) return alert('اكتب رقم هاتف صحيح (أو البريد الإلكتروني للموظفين).');

        const captchaToken = await waitForCaptchaToken();
        if (CAPTCHA_ON && !captchaToken) return alert('التحقق الأمني لسه بيحمّل. استنى ثانيتين وجرب تاني.');

        btn.disabled = true;
        const { error } = await db.auth.signInWithPassword({ email: isEmail ? raw.toLowerCase() : phoneToEmail(phone), password, options: { captchaToken } });

        if (error) {
            console.error('login error:', error);
            resetCaptcha();
            let msg = 'تعذر تسجيل الدخول الآن. حاول مرة تانية بعد شوية.';
            if (error.status === 429) {
                msg = 'محاولات كتير. استنى شوية وجرب تاني.';
            } else if (isCaptchaError(error)) {
                msg = CAPTCHA_MSG;
            } else if (error.code === 'user_banned' || /banned/i.test(error.message || '')) {
                msg = 'الحساب ده موقوف. تواصل مع الأكاديمية.';
            } else if (error.code === 'invalid_credentials' || /invalid login/i.test(error.message || '')) {
                msg = 'بيانات الدخول غير صحيحة.';      // رسالة واحدة لكل الحالات: مفيش كشف لمين مسجّل
            }
            btn.disabled = false;
            alert(msg);
            return;
        }
        btn.disabled = false;
        const { data: { session: ses } } = await db.auth.getSession();
        const staff = ses ? await getStaffInfo(ses.user.id) : null;
        if (staff) {                                         // موظف: على صفحة منصاته
            if (!staff.is_active) { await db.auth.signOut(); return alert('الحساب ده موقوف. تواصل مع الإدارة.'); }
            try { await db.auth.signOut({ scope: 'others' }); } catch (_) { /* مش مهم */ }   // حساب واحد = جهاز واحد
            clearStudentLogin();
            return goTo('portal.html');
        }
        if ((await getStudentStatus()) === 'pending') {            // لسه ماوافقوش على تسجيله
            await db.auth.signOut(); clearStudentLogin();
            return alert(PENDING_MSG);
        }
        markStudentLogin();
        await studentForcePasswordIfNeeded();
        goTo('profile.html');
    });
});

// ---------- 6) صفحة الملف الشخصي ----------
document.addEventListener('DOMContentLoaded', async () => {
    if (!document.getElementById('profileName')) return;

    const session = await getSession();
    if (!session) { window.location.href = 'login.html'; return; }
    { const st = await getStaffInfo(session.user.id); if (st && st.is_active) { goTo('portal.html'); return; } }
    if ((await getStudentStatus()) === 'pending') { await db.auth.signOut(); clearStudentLogin(); alert(PENDING_MSG); goTo('login.html'); return; }
    try { if (!localStorage.getItem(LOGIN_AT_KEY)) markStudentLogin(); } catch (_) {}     // جلسات قديمة: العدّاد يبدأ من هنا
    await studentForcePasswordIfNeeded();

    // RLS بيرجع صف الطالب نفسه فقط، حتى لو حد غيّر أي حاجة في المتصفح
    const { data: student, error } = await db.from('students')
        .select('name, phone, age, gender, membership_number')
        .eq('id', session.user.id)
        .maybeSingle();

    if (error || !student) {
        showProfileError(error, !error);
        return;
    }
    document.getElementById('profileName').textContent = student.name;
    document.getElementById('profilePhone').textContent = student.phone;
    document.getElementById('profileAge').textContent = student.age + ' سنة';
    document.getElementById('profileGender').textContent = student.gender === 'male' ? 'ذكر' : 'أنثى';
    const mem = document.getElementById('profileMembership');
    if (mem) mem.textContent = '#' + student.membership_number;
    loadSubscriptionBox(session.user.id);
    loadSessionHistory();
    initProfilePhoto(session.user.id);
    initQrCode(session.user.id);
    initTelegramLink();
});

// يشرح سبب فشل تحميل الملف الشخصي بدل ما يخرج المستخدم فجأة
function showProfileError(error, noRow) {
    const code = (error && error.code) || '';
    const m = ((error && error.message) || '').toLowerCase();
    let msg;
    if (noRow) {
        msg = 'الحساب ده مش حساب طالب. سجّل خروج وادخل برقم هاتف الطالب.';
    } else if (code === '42703' || code === 'PGRST204' || m.includes('column')) {
        msg = 'تعذر تحميل بياناتك حالياً. حاول مرة تانية بعد شوية أو تواصل مع الأكاديمية.';
    } else if (code === '42P01' || code === 'PGRST205' || m.includes('does not exist') || m.includes('schema cache')) {
        msg = 'تعذر تحميل بياناتك حالياً. حاول مرة تانية بعد شوية أو تواصل مع الأكاديمية.';
    } else if (code === '42501' || m.includes('permission denied')) {
        msg = 'تعذر تحميل بياناتك حالياً. حاول مرة تانية بعد شوية أو تواصل مع الأكاديمية.';
    } else if (m.includes('jwt') || (error && error.status === 401)) {
        msg = 'انتهت جلسة الدخول. سجّل خروج وادخل تاني.';
    } else if (m.includes('failed to fetch')) {
        msg = 'مفيش اتصال بالسيرفر. تأكد من الإنترنت وحدّث الصفحة.';
    } else {
        msg = 'تعذر تحميل بياناتك.';
    }
    console.error('profile load error:', error || 'no row');

    const card = document.createElement('div');
    card.className = 'md:col-span-2 rounded-3xl border border-red-800 bg-red-900/20 p-6 text-center';
    card.innerHTML = '<p class="text-red-300 font-bold mb-4"></p>' +
        '<div class="flex gap-3 justify-center flex-wrap">' +
        '<button type="button" class="px-5 py-2.5 rounded-full border border-red-500 text-red-400 font-bold hover:bg-red-900/30" id="errLogout">تسجيل خروج</button>' +
        '<button type="button" class="px-5 py-2.5 rounded-full border border-sky-500 text-sky-400 font-bold hover:bg-sky-900/50" id="errRetry">إعادة المحاولة</button></div>';
    card.children[0].textContent = msg;
    const grid = document.getElementById('profileName').closest('.grid');
    grid.innerHTML = '';
    grid.appendChild(card);
    document.getElementById('errLogout').onclick = logout;
    document.getElementById('errRetry').onclick = () => location.reload();
}


// ---------- 7) صفحة الاشتراكات: الكروت من قاعدة البيانات + طلب اشتراك ----------
const PLAN_ICONS = ['fa-calendar-day', 'fa-calendar-week', 'fa-calendar', 'fa-star'];

function planUnit(days) {
    if (days === 30) return 'ج.م / شهر';
    if (days === 90) return 'ج.م / 3 شهور';
    if (days === 365) return 'ج.م / سنة';
    return `ج.م / ${days} يوم`;
}
function mk(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function showPlansMsg(text, ok) {
    const box = document.getElementById('plansMsg');
    box.textContent = text;
    box.className = 'max-w-2xl mx-auto mb-8 rounded-xl border p-4 text-center font-semibold ' +
        (ok ? 'border-green-700 bg-green-900/20 text-green-300' : 'border-red-800 bg-red-900/20 text-red-300');
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

const STATUS_MSG = {
    invalid_code: 'الكود غير صحيح أو مستخدم من قبل أو منتهي.',
    too_many_attempts: 'محاولات خاطئة كتير. استنى 15 دقيقة وجرّب تاني.',
    already_active: 'عندك اشتراك نشط بالفعل. تقدر تفعّل الكود الجديد بعد انتهائه (الكود لن يُحرق).'
};

async function openPlanModal(type) {
    const session = await getSession();
    const wrap = mk('div', 'modal-backdrop');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const card = mk('div', 'modal-card relative w-full max-w-md rounded-3xl border border-slate-700 bg-slate-800 p-7 shadow-2xl');
    wrap.appendChild(card);
    const onKey = e => { if (e.key === 'Escape') close(); };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);

    const closeBtn = mk('button', 'absolute top-4 left-4 text-slate-400 hover:text-white text-xl leading-none', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'إغلاق');
    closeBtn.onclick = close;
    const show = (...nodes) => card.replaceChildren(closeBtn, ...nodes);
    const title = t => mk('h3', 'text-2xl font-black text-white mb-1', t);

    if (!session) {
        const row = mk('div', 'flex gap-3 mt-6');
        [['register.html', 'إنشاء حساب', 'bg-sky-500 text-white'], ['login.html', 'تسجيل الدخول', 'border border-sky-500 text-sky-400']].forEach(([h, t, c]) => {
            const a = mk('a', `flex-1 text-center font-bold py-3 rounded-xl ${c}`, t); a.href = h; row.appendChild(a);
        });
        show(title('سجّل الأول'), mk('p', 'text-slate-400 mt-2', 'لازم يكون عندك حساب عشان نربط الاشتراك بيك.'), row);
        return;
    }

    const { data: me } = await db.from('students').select('name, membership_number').eq('id', session.user.id).maybeSingle();
    const summary = `${Number(type.price).toLocaleString('en-US')} ج.م • ${type.sessions} حصة • ${planUnit(type.duration_days).replace('ج.م / ', '')}`;

    function viewInfo() {
        const list = mk('ol', 'space-y-3 my-6');
        ['تواصل معانا على واتساب وادفع قيمة الباقة', 'هنبعتلك كود تفعيل خاص بيك', 'اكتب الكود هنا والاشتراك يشتغل فوراً'].forEach((t, i) => {
            const li = mk('li', 'step-in flex items-center gap-3 text-slate-200');
            li.style.setProperty('--i', i);
            li.appendChild(mk('span', 'w-8 h-8 shrink-0 rounded-full bg-sky-500/20 text-sky-300 font-bold flex items-center justify-center', String(i + 1)));
            li.appendChild(mk('span', '', t));
            list.appendChild(li);
        });
        const text = `السلام عليكم، عايز أشترك في باقة ${type.name} (${Number(type.price).toLocaleString('en-US')} ج.م).` +
            (me ? `\nالاسم: ${me.name}\nرقم العضوية: ${me.membership_number}` : '');
        const wa = mk('a', 'flex items-center justify-center gap-2 w-full py-3 rounded-xl font-bold text-white bg-green-600 hover:bg-green-500 transition', 'تواصل على واتساب');
        wa.insertAdjacentElement('afterbegin', mk('i', 'fa-brands fa-whatsapp text-xl'));
        wa.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
        wa.target = '_blank'; wa.rel = 'noopener';
        const have = mk('button', 'w-full mt-3 py-3 rounded-xl font-bold text-sky-300 border border-sky-500/50 hover:bg-sky-900/40 transition', 'عندي كود تفعيل');
        have.type = 'button'; have.onclick = viewCode;
        show(title('اشتراك ' + type.name), mk('p', 'text-slate-400 text-sm', summary), list, wa, have);
    }

    function viewCode() {
        const input = mk('input', 'w-full text-center tracking-widest text-xl font-bold bg-slate-900 border border-slate-600 rounded-xl px-4 py-4 text-white focus:outline-none focus:ring-2 focus:ring-sky-500');
        input.setAttribute('dir', 'ltr'); input.placeholder = 'SW-XXXXX-XXXXX'; input.autocomplete = 'off'; input.spellcheck = false;
        input.addEventListener('input', () => {
            const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
            input.value = [v.slice(0, 2), v.slice(2, 7), v.slice(7)].filter(Boolean).join('-');
        });
        const msg = mk('p', 'hidden mt-3 text-sm text-center text-red-400');
        const go = mk('button', 'w-full mt-4 py-3 rounded-xl font-bold text-white bg-gradient-to-r from-sky-500 to-blue-600 hover:shadow-lg transition disabled:opacity-60', 'تفعيل الاشتراك');
        go.type = 'button';
        const back = mk('button', 'w-full mt-2 py-2 text-sm text-slate-400 hover:text-white', 'رجوع');
        back.type = 'button'; back.onclick = viewInfo;

        go.onclick = async () => {
            if (input.value.replace(/-/g, '').length < 12) { msg.textContent = 'اكتب الكود كامل (12 حرف ورقم).'; msg.classList.remove('hidden'); return; }
            go.disabled = true; msg.classList.add('hidden');
            const { data, error } = await db.rpc('redeem_subscription_code', { p_code: input.value });
            go.disabled = false;
            if (error || !['ok', 'queued'].includes(data)) {
                if (error) console.error(error);
                msg.textContent = error ? 'تعذر التفعيل الآن. جرّب تاني.' : (STATUS_MSG[data] || 'حصل خطأ غير متوقع.');
                msg.classList.remove('hidden');
                return;
            }
            viewDone(data === 'queued');
        };
        show(title('أدخل كود التفعيل'), mk('p', 'text-slate-400 text-sm mb-5', 'الكود اللي وصلك من الإدارة بعد الدفع. بيشتغل مرة واحدة.'), input, msg, go, back);
        input.focus();
    }

    function viewDone(queued) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'w-20 h-20 mx-auto text-green-400');
        svg.innerHTML = '<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".35"/><path class="check" d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
        show(svg, mk('h3', 'text-2xl font-black text-white text-center mt-4', (queued ? 'تم تسجيل تجديدك' : 'تم تفعيل اشتراكك')), mk('p', 'text-slate-400 text-center mt-2', (queued ? 'هيبدأ تلقائياً بعد انتهاء اشتراكك الحالي. ' : '') + 'جاري تحويلك لملفك الشخصي...'));
        setTimeout(() => { window.location.href = 'profile.html'; }, 2200);
    }

    viewInfo();
}

document.addEventListener('DOMContentLoaded', async () => {
    const grid = document.getElementById('plansGrid');
    if (!grid) return;

    const { data: types, error } = await db.from('subscription_types')
        .select('*').eq('is_active', true).order('sort_order');

    grid.innerHTML = '';
    if (error) {
        console.error(error);
        grid.appendChild(mk('p', 'md:col-span-3 text-center text-red-400', 'تعذر تحميل الباقات. حدّث الصفحة وجرّب تاني.'));
        return;
    }
    if (!types.length) {
        grid.appendChild(mk('p', 'md:col-span-3 text-center text-slate-400', 'لا توجد باقات متاحة حالياً.'));
        return;
    }

    types.forEach((t, i) => {
        const featured = t.is_featured;
        const card = mk('div', 'bg-slate-800 rounded-3xl p-8 relative transition-all duration-300 ' +
            (featured ? 'border-2 border-sky-500 shadow-2xl md:-translate-y-4'
                      : 'border border-slate-700 shadow-sm hover:shadow-2xl'));

        card.classList.add('plan-card');
        if (featured) card.classList.add('plan-featured');
        card.style.setProperty('--i', i);
        if (featured) {
            card.appendChild(mk('div', 'absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-gradient-to-r from-sky-500 to-blue-600 text-white px-4 py-1 rounded-full text-sm font-bold shadow-lg', 'الأكثر طلباً'));
        }
        const icon = mk('div', 'w-14 h-14 bg-sky-900/40 text-sky-400 rounded-2xl flex items-center justify-center mb-6' + (featured ? ' mt-2' : ''));
        icon.appendChild(mk('i', 'fa-solid text-2xl ' + PLAN_ICONS[i % PLAN_ICONS.length]));
        card.appendChild(icon);

        card.appendChild(mk('h3', 'text-2xl font-bold text-white mb-2', t.name));
        card.appendChild(mk('p', 'text-slate-400 text-sm mb-6', t.description || ''));

        const price = mk('div', 'mb-6');
        price.appendChild(mk('span', 'text-4xl font-black text-white', Number(t.price).toLocaleString('en-US')));
        price.appendChild(mk('span', 'text-slate-400 font-semibold mr-1', ' ' + planUnit(t.duration_days)));
        card.appendChild(price);

        const ul = mk('ul', 'space-y-3 mb-8 text-slate-300');
        const items = [`${t.sessions} حصة تدريبية`, ...(Array.isArray(t.features) ? t.features : [])];
        items.forEach(f => {
            const li = mk('li', 'flex items-center gap-3');
            li.appendChild(mk('i', 'fa-solid fa-check-circle text-sky-500'));
            li.appendChild(mk('span', '', f));
            ul.appendChild(li);
        });
        card.appendChild(ul);

        const btn = mk('button', 'block w-full text-center font-bold py-3 rounded-xl transition-all ' +
            (featured ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg hover:shadow-xl hover:-translate-y-0.5'
                      : 'bg-slate-700 text-white hover:bg-slate-600'), 'اشترك الآن');
        btn.type = 'button';
        btn.addEventListener('click', () => openPlanModal(t));
        card.appendChild(btn);

        grid.appendChild(card);
    });
});

// ---------- 8) حالة الاشتراك في الملف الشخصي ----------
const SUB_STATUS = {
    new:              { text: 'طلب جديد، في انتظار مراجعة الإدارة', cls: 'border-sky-800 bg-sky-900/20 text-sky-300' },
    review:           { text: 'قيد المراجعة',                       cls: 'border-sky-800 bg-sky-900/20 text-sky-300' },
    awaiting_payment: { text: 'في انتظار تأكيد الدفع',              cls: 'border-yellow-700 bg-yellow-900/20 text-yellow-300' },
    active:           { text: 'اشتراك نشط',                         cls: 'border-green-700 bg-green-900/20 text-green-300' },
    expired:          { text: 'منتهي',                              cls: 'border-red-800 bg-red-900/20 text-red-300' },
    suspended:        { text: 'موقوف',                              cls: 'border-red-800 bg-red-900/20 text-red-300' },
    cancelled:        { text: 'ملغي',                               cls: 'border-red-800 bg-red-900/20 text-red-300' },
    deleted:          { text: 'تم حذف اشتراكك',                     cls: 'border-red-800 bg-red-900/20 text-red-300' }
};

async function loadSubscriptionBox(studentId) {
    const box = document.getElementById('subscriptionBox');
    if (!box) return;

    const { data, error } = await db.from('subscriptions')
        .select('status, start_date, end_date, total_sessions, used_sessions, subscription_types(name)')
        .eq('student_id', studentId)
        .order('created_at', { ascending: false });

    if (error) { console.error('subscription load error:', error); return; }
    if (!data || !data.length) return;           // يفضل الشكل الافتراضي "لا يوجد اشتراك"

    const today = new Date().toLocaleDateString('en-CA');          // YYYY-MM-DD
    const fmt = d => d ? new Date(d).toLocaleDateString('en-GB') : '-';
    const live = data.filter(s => s.status === 'active' && s.end_date >= today)
                     .sort((a, b) => a.start_date.localeCompare(b.start_date));
    const sub = live[0] || data[0];
    const upcoming = live.slice(1);
    // اشتراك حالته active لكن تاريخه خلص = منتهي
    const effStatus = (sub.status === 'active' && sub.end_date < today) ? 'expired' : sub.status;

    const st = SUB_STATUS[effStatus] || { text: effStatus, cls: 'border-slate-700 text-slate-300' };
    const typeName = s => (s.subscription_types && s.subscription_types.name) || '';
    const row = (label, value) => {
        const r = mk('div', 'flex justify-between items-center gap-3');
        r.appendChild(mk('span', 'text-slate-400', label));
        r.appendChild(mk('span', 'font-semibold text-white text-left', value));
        return r;
    };

    box.innerHTML = '';
    const head = mk('div', `p-4 rounded-xl text-center border ${st.cls}`);
    head.appendChild(mk('p', 'font-bold', st.text));
    if (typeName(sub)) head.appendChild(mk('p', 'text-sm opacity-80 mt-1', 'باقة ' + typeName(sub)));
    box.appendChild(head);

    box.appendChild(row('الحصص المتبقية:', `${sub.total_sessions - sub.used_sessions} من ${sub.total_sessions}`));
    if (effStatus === 'active') {
        box.appendChild(row('بداية الاشتراك:', fmt(sub.start_date)));
        box.appendChild(row('نهاية الاشتراك:', fmt(sub.end_date)));
    }
    upcoming.forEach(u => box.appendChild(row('التجديد القادم:', `${typeName(u)} يبدأ ${fmt(u.start_date)}`)));

    const a = mk('a', 'block text-center font-bold text-sky-400 border border-sky-500/50 rounded-xl py-2.5 hover:bg-sky-900/40 transition',
        live.length ? 'تجديد أو إضافة باقة' : 'اشترك من جديد');
    a.href = 'subscriptions.html';
    box.appendChild(a);
}


// ---------- 7) صورة الطالب (تخزين خاص + روابط مؤقتة) ----------
const PHOTO_BUCKET = 'student-photos';
const photoPath = id => `${id}/photo.jpg`;

async function toSquareJpeg(file, size = 400) {
    if (!file || !/^image\//.test(file.type)) throw new Error('not_image');
    if (file.size > 15 * 1024 * 1024) throw new Error('too_big');
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = () => rej(new Error('bad_image'));
            i.src = url;
        });
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        if (!side) throw new Error('bad_image');
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        return await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('encode_failed')), 'image/jpeg', 0.85));
    } finally { URL.revokeObjectURL(url); }
}
function photoErrorText(err) {
    const m = String((err && err.message) || '');
    if (m === 'not_image') return 'اختار ملف صورة (JPG أو PNG).';
    if (m === 'too_big') return 'الصورة كبيرة قوي. اختار صورة أصغر.';
    if (m === 'bad_image') return 'الصورة دي مش مدعومة. جرّب صورة JPG أو PNG.';
    return 'تعذر رفع الصورة. حاول مرة تانية.';
}

function initProfilePhoto(studentId) {
    const btn = document.getElementById('photoBtn');
    if (!btn) return;
    const input = document.getElementById('photoInput'), img = document.getElementById('profilePhoto'),
          icon = document.getElementById('profilePhotoIcon'), msg = document.getElementById('photoMsg'),
          rm = document.getElementById('photoRemove');
    const say = (text, ok) => { msg.textContent = text; msg.className = 'text-xs mt-3 ' + (ok ? 'text-green-400' : 'text-red-400'); };

    async function show() {
        const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrl(photoPath(studentId), 300);
        const has = !error && !!(data && data.signedUrl);
        img.classList.toggle('hidden', !has);
        icon.classList.toggle('hidden', has);
        rm.classList.toggle('hidden', !has);
        if (has) img.src = data.signedUrl;
    }

    btn.onclick = () => input.click();
    input.onchange = async () => {
        const file = input.files[0]; input.value = '';
        if (!file) return;
        btn.disabled = true; say('جاري رفع الصورة...', true);
        try {
            const blob = await toSquareJpeg(file);
            const { error } = await db.storage.from(PHOTO_BUCKET).upload(photoPath(studentId), blob, { contentType: 'image/jpeg', upsert: true });
            if (error) throw error;
            say('تم حفظ الصورة.', true);
            await show();
        } catch (err) {
            console.error('photo upload error:', err);
            say(photoErrorText(err), false);
        } finally { btn.disabled = false; }
    };
    rm.onclick = async () => {
        if (!confirm('حذف صورتك؟')) return;
        const { error } = await db.storage.from(PHOTO_BUCKET).remove([photoPath(studentId)]);
        if (error) { console.error('photo remove error:', error); return say('تعذر حذف الصورة.', false); }
        say('تم حذف الصورة.', true);
        show();
    };
    show();
}


// ---------- 8) كود الحضور (QR): بيظهر دقيقة، وبيتجدد بطلب جديد ----------
// الكود بيتولّد من السيرفر (student_issue_qr) وصلاحيته قصيرة. اللي بيتحط في الـ QR رابط لصفحة qr.html
// في موقعنا، فلو اتصوّر بكاميرا عادية يفتح الصفحة دي، ولو اتمسح من موقع الإدارة بيظهر الطالب لوحده.
const QR_SHOW_SECONDS = 60;

function drawQr(canvas, text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), cell = 6, quiet = 4, size = (n + quiet * 2) * cell;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
}

function initQrCode(uid) {
    const show = document.getElementById('qrShow');
    if (!show) return;
    const box = document.getElementById('qrBox'), canvas = document.getElementById('qrCanvas'),
          timerEl = document.getElementById('qrTimer'), renew = document.getElementById('qrRenew'),
          msg = document.getElementById('qrMsg'), codeEl = document.getElementById('qrCodeText');
    const KEY = 'qrShown';                       // بيفضل طول ما التاب مفتوح، علشان لو خرج من الصفحة ورجع يلاقي نفس الكود
    let tick = null;
    const say = text => { msg.textContent = text || ''; msg.classList.toggle('hidden', !text); };
    const stopTick = () => { if (tick) { clearInterval(tick); tick = null; } };
    const save = st => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {} };
    const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) { return null; } };

    function showExpired() {                     // انتهى: الكود يختفي ويطلب كود جديد
        stopTick();
        show.classList.add('hidden');
        box.classList.remove('hidden');
        canvas.parentElement.classList.add('hidden');
        canvas.width = canvas.height = 1;
        codeEl.textContent = ''; codeEl.classList.add('hidden');
        timerEl.textContent = 'انتهى الكود.';
        renew.classList.remove('hidden');
    }
    function display(st) {                       // st = { uid, token, code, end }
        drawQr(canvas, new URL('qr.html', location.href).href + '#t=' + st.token);
        codeEl.textContent = st.code ? st.code.slice(0, 4) + ' ' + st.code.slice(4) : '';
        codeEl.classList.remove('hidden');
        show.classList.add('hidden');
        box.classList.remove('hidden');
        canvas.parentElement.classList.remove('hidden');
        renew.classList.add('hidden');
        stopTick();
        const update = () => {
            const left = Math.ceil((st.end - Date.now()) / 1000);
            if (left > 0) { timerEl.textContent = `الكود بيختفي بعد ${left} ثانية`; return; }
            save({ uid, end: st.end, expired: true });   // منحتفظش بالكود بعد ما ينتهي
            showExpired();
        };
        update();
        if (Date.now() < st.end) tick = setInterval(update, 250);
    }

    async function issue(btn) {
        say(''); stopTick();
        btn.disabled = true;
        try {
            if (typeof qrcode === 'undefined') throw new Error('qr_lib_missing');
            const { data, error } = await db.rpc('student_issue_qr');
            const row = data && data[0];
            if (error || !row || !row.qr_token) throw error || new Error('no_token');
            const st = { uid, token: row.qr_token, code: row.qr_code, end: Date.now() + QR_SHOW_SECONDS * 1000 };
            save(st);
            display(st);
        } catch (err) {
            console.error('qr issue error:', err);
            say(err && err.message === 'qr_lib_missing'
                ? 'تعذر تحميل مكتبة الكود. تأكد من الإنترنت وحدّث الصفحة.'
                : 'تعذر إنشاء الكود. حاول مرة تانية. (لو حسابك مقفول تواصل مع الأكاديمية)');
        } finally { btn.disabled = false; }
    }
    show.onclick = () => issue(show);
    renew.onclick = () => issue(renew);

    // رجوع للصفحة: نفس الكود والعدّاد بيكمّل، أو رسالة الانتهاء لو خلص
    const st = load();
    if (st && st.uid === uid) {
        if (st.token && st.end > Date.now()) display(st);
        else if (Date.now() - st.end < 10 * 60 * 1000) showExpired();
        else { try { sessionStorage.removeItem(KEY); } catch (_) {} }
    }
}

document.addEventListener('DOMContentLoaded', () => initCaptcha('captchaBox'));

// ---------- كلمة سر مؤقتة: لازم الطالب يختار كلمة جديدة قبل ما يكمّل ----------
// بتتفعّل لما الإدارة تعمل "كلمة سر جديدة" للطالب (reset-password + step21.sql).
async function studentForcePasswordIfNeeded() {
    const { data: must, error: mErr } = await db.rpc('my_student_must_change');
    if (mErr) { console.error('my_student_must_change error (step21 اتنفذ؟):', mErr); return; }
    if (must !== true) return;

    const EYE_ON = '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M2.04 12.32a1 1 0 0 1 0-.64C3.42 7.51 7.36 4.5 12 4.5c4.64 0 8.57 3.01 9.96 7.18.07.21.07.43 0 .64C20.58 16.49 16.64 19.5 12 19.5c-4.64 0-8.57-3.01-9.96-7.18Z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>';
    const EYE_OFF = '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M3.98 8.22A10.48 10.48 0 0 0 1.93 12c1.39 4.18 5.33 7.19 9.97 7.19 1.99 0 3.84-.55 5.42-1.51M6.23 6.23A10.45 10.45 0 0 1 12 4.5c4.64 0 8.58 3.01 9.97 7.18a10.5 10.5 0 0 1-4.29 5.45M6.23 6.23 3 3m3.23 3.23 3.65 3.65m7.89 7.89L21 21m-3.23-3.23-3.65-3.65m0 0a3 3 0 1 0-4.24-4.24m4.24 4.24L9.88 9.88"/></svg>';
    const INPUT = 'w-full bg-slate-900 border border-slate-600 rounded-xl px-4 py-3 pl-12 focus:outline-none focus:ring-2 focus:ring-sky-500 text-white transition';

    await new Promise(resolve => {
        const wrap = mk('div', 'fixed inset-0 z-[100] bg-slate-900 flex items-center justify-center p-4');
        const card = mk('form', 'w-full max-w-sm bg-slate-800 border border-slate-700 rounded-3xl shadow-2xl p-6');
        const field = () => {
            const input = Object.assign(mk('input', INPUT), { type: 'password', required: true, minLength: 8, maxLength: 64, autocomplete: 'new-password' });
            const box = mk('div', 'relative mb-3');
            const eye = Object.assign(mk('button', 'absolute inset-y-0 left-0 px-4 text-slate-400 hover:text-sky-400 transition'), { type: 'button' });
            eye.setAttribute('aria-label', 'إظهار أو إخفاء كلمة السر');
            eye.innerHTML = EYE_ON;
            eye.onclick = () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; eye.innerHTML = show ? EYE_OFF : EYE_ON; };
            box.append(input, eye);
            return { input, box };
        };
        const f1 = field(), f2 = field();
        const err = mk('p', 'hidden text-sm text-red-400 mb-3');
        const go = mk('button', 'w-full bg-gradient-to-r from-sky-500 to-blue-600 text-white py-3 rounded-xl font-bold disabled:opacity-60', 'حفظ كلمة السر والدخول');
        const out = Object.assign(mk('button', 'w-full mt-3 text-sm text-slate-400 hover:text-white', 'خروج'), { type: 'button' });
        out.onclick = async () => { try { sessionStorage.removeItem('qrShown'); } catch (_) {} await db.auth.signOut(); window.location.href = 'login.html'; };
        card.append(mk('h1', 'text-xl font-black text-white mb-1', 'اختار كلمة سر جديدة'),
            mk('p', 'text-slate-400 text-sm mb-4', 'كلمة السر اللي دخلت بيها مؤقتة. اختار كلمة سر خاصة بيك (8 حروف على الأقل) علشان تكمّل.'),
            mk('label', 'block text-sm font-semibold text-slate-300 mb-1', 'كلمة السر الجديدة'), f1.box,
            mk('label', 'block text-sm font-semibold text-slate-300 mb-1', 'أعد كتابتها'), f2.box, err, go, out);
        const fail = t => { err.textContent = t; err.classList.remove('hidden'); };
        card.addEventListener('submit', async e => {
            e.preventDefault();
            err.classList.add('hidden');
            if (f1.input.value.length < 8) return fail('كلمة السر لازم تكون 8 حروف على الأقل.');
        if (!/[a-z]/.test(f1.input.value) || !/[A-Z]/.test(f1.input.value) || !/[0-9]/.test(f1.input.value) || !/[^A-Za-z0-9]/.test(f1.input.value)) return fail('كلمة السر لازم يكون فيها حرف كبير وحرف صغير ورقم ورمز.');
            if (f1.input.value !== f2.input.value) return fail('الكلمتين مش متطابقتين.');
            go.disabled = true;
            const { error } = await db.auth.updateUser({ password: f1.input.value });
            if (error) {
                console.error('student update password error:', error);
                go.disabled = false;
                return fail(error.code === 'same_password' ? 'الكلمة الجديدة لازم تختلف عن المؤقتة.'
                    : error.code === 'weak_password' ? 'كلمة السر ضعيفة. جرّب كلمة أقوى.' : 'تعذر تغيير كلمة السر. حاول مرة تانية.');
            }
            const { error: e2 } = await db.rpc('clear_student_must_change');
            if (e2) { console.error('clear student flag error:', e2); go.disabled = false; return fail('اتغيّرت كلمة السر لكن تعذر إكمال الدخول. ادخل بالكلمة الجديدة.'); }
            wrap.remove();
            resolve();
        });
        wrap.append(card); document.body.append(wrap);
        f1.input.focus();
    });
}


// ---------- 8) صفحة "منصاتي" (portal.html): أزرار المنصات المسموحة للموظف ----------
document.addEventListener('DOMContentLoaded', async () => {
    const box = document.getElementById('portalBox');
    if (!box) return;
    const session = await getSession();
    if (!session) return goTo('login.html');
    const staff = await getStaffInfo(session.user.id);
    if (!staff) return goTo('profile.html');                 // طالب مش موظف
    if (!staff.is_active) { await db.auth.signOut(); alert('الحساب ده موقوف. تواصل مع الإدارة.'); return goTo('login.html'); }

    const PLATFORMS = {
        admin: { url: ADMIN_URL, icon: staff.role === 'coach' ? 'fa-people-group' : 'fa-user-shield',
                 title: staff.role === 'coach' ? 'منصة المدرب' : 'منصة الإدارة', desc: staff.role === 'coach' ? 'مجموعاتك وتسجيل الحضور' : 'الطلاب والأكواد والباقات والمجموعات' },
        scan:  { url: SCAN_URL, icon: 'fa-qrcode', title: 'منصة المسح', desc: 'مسح كود الطالب وتسجيل الحضور' },
    };
    // منصة الإدارة بالرتبة (نائب/مشرف/مؤسس/مدرب)، ومنصة المسح بالصلاحية (step28). لو الصلاحيات مش متاحة نرجع للرتبة.
    const base = STAFF_PLATFORMS[staff.role] || [];
    let keys = base;
    const { data: pm, error: pmErr } = await db.rpc('my_permissions');
    if (!pmErr && pm && !Object.values(pm).every(v => v === 'deny')) {          // كله deny = لسه ماعدّاش التحقق بخطوتين، فنثبت على الرتبة
        keys = base.filter(k => k !== 'scan');
        if (pm.scan !== 'deny') keys.push('scan');
        if (staff.role === 'receptionist') keys = keys.filter(k => k !== 'admin');
    }
    const allowed = keys.map(k => PLATFORMS[k]);
    const stay = new URLSearchParams(window.location.search).has('stay');
    if (allowed.length === 1 && !stay) return goTo(allowed[0].url);      // منصة واحدة بس: دخول مباشر

    box.replaceChildren();
    const hello = document.createElement('div');
    hello.innerHTML = '<p class="portal-hi"></p><p class="portal-role"></p>';
    hello.querySelector('.portal-hi').textContent = 'أهلاً ' + staff.name;
    hello.querySelector('.portal-role').textContent = STAFF_ROLE_AR[staff.role] || staff.role;
    box.append(hello);
    if (!allowed.length) {
        const p = document.createElement('p'); p.className = 'portal-empty';
        p.textContent = 'مفيش منصات متاحة لحسابك. تواصل مع الإدارة.'; box.append(p); return;
    }
    const grid = document.createElement('div'); grid.className = 'portal-grid';
    allowed.forEach(p => {
        const a = document.createElement('a'); a.className = 'portal-card'; a.href = p.url;
        a.innerHTML = '<span class="portal-ico"><i class="fa-solid"></i></span><h2></h2><p></p>';
        a.querySelector('i').classList.add(p.icon);
        a.querySelector('h2').textContent = p.title; a.querySelector('p').textContent = p.desc;
        grid.append(a);
    });
    box.append(grid);
});

// بيانات الأكاديمية من القاعدة (step39). textContent بس، واللينكات https فقط.
db.from('academy_info').select('*').eq('id', 1).single().then(({ data }) => {
    if (!data) return;
    WHATSAPP_NUMBER = data.whatsapp;
    ACADEMY_EMAIL = data.email;
    document.querySelectorAll('[data-info]').forEach(el => { el.textContent = data[el.dataset.info] || ''; });
    document.querySelectorAll('[data-info-link]').forEach(a => {
        const k = a.dataset.infoLink;
        const url = k === 'whatsapp' ? (data.whatsapp ? 'https://wa.me/' + data.whatsapp : '') : data[k];
        if (url && url.startsWith('https://')) a.href = url; else a.classList.add('hidden');
    });
});

// ربط تليجرام من حساب الطالب (step40). الألوان inline لأن tailwind.css مبني مسبقاً.
async function initTelegramLink() {
    const anchor = document.getElementById('subscriptionBox');
    if (!anchor) return;
    const wrap = document.createElement('div');
    wrap.style.marginTop = '1rem';
    anchor.after(wrap);
    const base = 'display:block;width:100%;text-align:center;font-weight:700;border-radius:.75rem;padding:.75rem;';
    let link = '';
    async function paint() {
        const { data: linked, error } = await db.rpc('student_telegram_status');
        if (error) { console.error('telegram status error:', error); return wrap.replaceChildren(); }
        if (linked) {
            const ok = mk('div', '', '✅ حسابك مرتبط بتليجرام');
            ok.style.cssText = base + 'color:#4ade80;border:1px solid #22c55e;background:rgba(34,197,94,.12);';
            return wrap.replaceChildren(ok);
        }
        // اللينك بيتجهز قبل الضغطة عشان المتصفح مايمنعش فتحه
        const { data: token, error: e2 } = await db.rpc('student_telegram_token');
        if (e2) { console.error('telegram token error:', e2); return wrap.replaceChildren(); }
        link = 'https://t.me/captain_abdelkader_bot?start=s_' + token;
        const a = mk('a', '', 'ربط تليجرام');
        a.style.cssText = base + 'color:#fff;background:#229ED9;';
        Object.assign(a, { href: link, target: '_blank', rel: 'noopener' });
        const hint = mk('p', 'text-slate-400 text-sm', 'يوصلك تذكير قبل ما اشتراكك يخلص. دوس الزرار وبعدين Start.');
        hint.style.marginTop = '.5rem';
        wrap.replaceChildren(a, hint);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });   // لما يرجع من تليجرام
    paint();
    setInterval(() => { if (!document.hidden) paint(); }, 8 * 60 * 1000);   // اللينك صالح 10 دقايق
}

// نموذج "تواصل معنا": بيفتح Gmail (أو تطبيق البريد على الموبايل) بالرسالة جاهزة لإيميل الأكاديمية.
let ACADEMY_EMAIL = '';
(() => {
    const form = document.getElementById('contactForm');
    if (!form) return;
    form.addEventListener('submit', e => {
        e.preventDefault();
        if (!ACADEMY_EMAIL) return alert('الإرسال غير متاح دلوقتي، كلّمنا على التليفون.');
        const [name, email, subject, message] = [...form.querySelectorAll('input, textarea')].map(el => el.value.trim());
        const to = encodeURIComponent(ACADEMY_EMAIL), su = encodeURIComponent(subject);
        const body = encodeURIComponent(`الاسم: ${name}\nالإيميل: ${email}\n\n${message}`);
        if (/Android|iPhone|iPad/i.test(navigator.userAgent)) window.location.href = `mailto:${to}?subject=${su}&body=${body}`;
        else window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${body}`, '_blank', 'noopener');
    });
})();

// عين إظهار كلمة السر لأي خانة بتظهر بعد تحميل الصفحة كمان
(() => {
    const add = () => document.querySelectorAll('input[type="password"]').forEach(input => {
        if (input.dataset.eye || input.parentElement.querySelector(':scope > button[aria-label*="كلمة السر"]')) return;
        input.dataset.eye = '1';
        const wrap = document.createElement('div');
        wrap.style.position = 'relative';
        input.before(wrap);
        wrap.append(input);
        if (input.classList.contains('mb-4')) { input.classList.remove('mb-4'); wrap.style.marginBottom = '1rem'; }
        input.style.paddingLeft = '3rem';
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: '👁' });
        b.setAttribute('aria-label', 'إظهار أو إخفاء كلمة السر');
        b.style.cssText = 'position:absolute;left:0;top:0;bottom:0;padding:0 .9rem;';
        b.onclick = () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; b.textContent = show ? '🙈' : '👁'; };
        wrap.append(b);
    });
    const start = () => { add(); new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start)); else start();
})();

// قايمة شروط كلمة السر الجديدة، بتتعلّم وإنت بتكتب
(() => {
    const RULES = [['حرف كبير (A-Z)', /[A-Z]/], ['حرف صغير (a-z)', /[a-z]/], ['رقم', /[0-9]/], ['رمز زي @ # !', /[^A-Za-z0-9]/]];
    const add = () => document.querySelectorAll('input[autocomplete="new-password"], #sPass').forEach(input => {
        const scope = input.closest('form') || document.body;
        if (input.id === 'confirmPassword' || scope.querySelector('[data-pwlist]')) return;
        const min = input.minLength > 0 ? input.minLength : 8;
        const list = document.createElement('ul');
        list.dataset.pwlist = '1';
        list.style.cssText = 'font-size:.8rem;margin:.4rem 0 .8rem;line-height:1.7';
        const items = [[`${min} حروف على الأقل`, { test: v => v.length >= min }], ...RULES];
        const paint = () => list.replaceChildren(...items.map(([t, r]) => {
            const li = document.createElement('li'), ok = r.test(input.value);
            li.textContent = (ok ? '✅ ' : '▫️ ') + t;
            li.style.color = ok ? '#4ade80' : '#94a3b8';
            return li;
        }));
        input.addEventListener('input', paint);
        paint();
        (input.parentElement.querySelector(':scope > button') ? input.parentElement : input).after(list);
    });
    const start = () => { add(); new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 50)); else setTimeout(start, 50);
})();

// سجل حصص الطالب: حضور / عذر / خصم، وامتى والسبب
async function loadSessionHistory() {
    const anchor = document.getElementById('subscriptionBox');
    if (!anchor) return;
    const { data, error } = await db.rpc('student_session_history');
    if (error) return console.error('history error:', error);
    const box = document.createElement('div');
    box.className = 'bg-slate-800 border border-slate-700 rounded-2xl p-5 mt-4';
    const line = (cls, text) => box.append(Object.assign(document.createElement('p'), { className: cls, textContent: text }));
    line('font-bold text-sky-400 mb-2', 'سجل حصصي');
    if (!data.length) line('text-sm text-slate-400', 'لسه مفيش حصص متسجلة.');
    data.forEach(x => line('text-sm border-t border-slate-700 py-1', `${x.date.split('-').reverse().join('/')} • ${x.type}`
        + (x.at ? ` • اتسجلت ${new Date(x.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })}` : '')
        + (x.reason ? ` • السبب: ${x.reason}` : '')));
    anchor.after(box);
}
