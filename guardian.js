// صفحة ولي الأمر: جلسة منفصلة عن جلسة الطلاب والموظفين
(() => {
    const g = id => document.getElementById(id);
    const gdb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'swim-guardian' } });
    const say = t => { g('gMsg').textContent = t; };
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
    const day = d => d.split('-').reverse().join('/');
    initCaptcha('gCaptcha');

    async function show() {
        const { data: { session } } = await gdb.auth.getSession();
        g('gOut').classList.toggle('hidden', !!session);
        g('gIn').classList.toggle('hidden', !session);
        if (!session) return;
        const { data, error } = await gdb.rpc('guardian_children');
        if (error) return say('تعذر تحميل البيانات.');
        g('gKids').replaceChildren(...(data.length ? data.map(k => {
            const card = el('div', 'bg-slate-800 border border-slate-700 rounded-2xl p-4 mb-4');
            card.append(el('h2', 'font-bold text-sky-400 mb-2', k.name));
            if (!k.subs.length) card.append(el('p', 'text-sm', 'مفيش اشتراك نشط.'));
            k.subs.forEach(s => card.append(el('p', 'text-sm', `الحصص المتبقية: ${s.left} من ${s.total} • آخر يوم ${day(s.end)}`)));
            card.append(el('p', 'font-bold mt-3', 'آخر الحضور'));
            k.attendance.forEach(t => card.append(el('p', 'text-sm text-slate-300', new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }))));
            if (!k.attendance.length) card.append(el('p', 'text-sm', '—'));
            if (k.deductions.length) card.append(el('p', 'font-bold mt-3', 'الخصومات'));
            k.deductions.forEach(d => card.append(el('p', 'text-sm text-slate-300', `${day(d.date)} • ${d.kind === 'absence' ? 'غياب' : 'خصم من الإدارة'}${d.back ? ' (اترجّعت)' : ''}`)));
            return card;
        }) : [el('p', 'text-center mb-4', 'مفيش أبناء مربوطين بحسابك.')]));
    }

    g('gLogin').addEventListener('submit', async e => {
        e.preventDefault();
        const token = await waitForCaptchaToken();
        if (CAPTCHA_ON && !token) return say('التحقق الأمني لسه بيحمّل. استنى ثانيتين وجرب تاني.');
        const { error } = await gdb.auth.signInWithPassword({
            email: `${normalizePhone(g('lPhone').value)}@guardians.swimacademy-app.com`, password: g('lPass').value,
            options: { captchaToken: token || undefined } });
        resetCaptcha();
        if (error) return say('الرقم أو كلمة السر غلط.');
        say(''); show();
    });

    g('gSet').addEventListener('submit', async e => {
        e.preventDefault();
        const { error } = await gdb.functions.invoke('guardian-account', { body: {
            phone: normalizePhone(g('sPhone').value), childPhone: normalizePhone(g('sChild').value),
            code: normalizePhone(g('sCode').value), password: g('sPass').value } });
        if (error) {
            const b = await error.context?.json?.().catch(() => null);
            return say(b?.error || 'تعذر التنفيذ.');
        }
        // تسجيل الدخول على طول بعد التسجيل
        const phone = normalizePhone(g('sPhone').value), password = g('sPass').value;
        const token = await waitForCaptchaToken();
        const { error: inErr } = await gdb.auth.signInWithPassword({
            email: `${phone}@guardians.swimacademy-app.com`, password, options: { captchaToken: token || undefined } });
        resetCaptcha();
        e.target.reset();
        g('lPhone').value = phone;
        say(inErr ? 'تم التسجيل بنجاح ✅ اكتب كلمة السر فوق وادخل.' : 'تم التسجيل بنجاح ✅');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (!inErr) show();
    });

    g('gExit').addEventListener('click', async () => { await gdb.auth.signOut({ scope: 'local' }); show(); });
    show();
})();
