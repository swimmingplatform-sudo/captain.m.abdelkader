// شريط علوي + فوتر مشتركين لكل الصفحات (تعديل واحد يظهر في الكل) + ظهور عند التمرير
(function () {
    document.documentElement.classList.add('js');
    const here = location.pathname.split('/').pop() || 'index.html';
    const onProfile = document.body.dataset.nav === 'profile';
    const links = [['contact.html', 'تواصل معنا']];
    const onLogin = here === 'login.html';

    const nav = document.getElementById('site-nav');
    if (nav) nav.innerHTML = `
    <nav class="fixed w-full z-50 h-20 flex items-center bg-slate-900/80 backdrop-blur-md border-b border-slate-700/60">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex items-center justify-between">
        <a href="index.html" class="flex items-center gap-3">
          <svg viewBox="0 0 40 40" class="w-10 h-10" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#0e9aa8"/>
            <path d="M5 24c4-5 8-5 12 0s8 5 12 0 5-3 6-2" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
            <path d="M5 16c4-5 8-5 12 0s8 5 12 0 5-3 6-2" fill="none" stroke="#8eeae6" stroke-width="3" stroke-linecap="round" opacity=".8"/></svg>
          <div><p class="font-black text-xl text-white leading-tight" style="font-family:'Reem Kufi'">أكاديمية السباحة</p>
          <p class="text-[10px] text-sky-300 font-semibold tracking-[.25em]">SWIMMING ACADEMY</p></div>
        </a>
        <div class="flex items-center gap-8">
          ${links.map(([h, t]) => `<a href="${h}" class="nav-link ${h === here ? 'active' : ''}">${t}</a>`).join('')}
        </div>
        <div class="flex items-center gap-3">
          ${onProfile
            ? '<button data-logout class="btn-ghost px-5 py-2 text-red-300 border-red-400/60">تسجيل خروج</button>'
            : onLogin ? '<a href="register.html" class="btn-ghost px-5 py-2">تسجيل</a>'
            : '<a href="login.html" id="login-btn" class="btn-ghost px-5 py-2">دخول</a><a href="profile.html" id="profile-btn" class="hidden btn-ghost px-5 py-2">ملفي الشخصي</a>'}
        </div>
      </div>
    </nav>`;

    const foot = document.getElementById('site-footer');
    if (foot) foot.innerHTML = `
    <footer class="bg-slate-950 text-slate-400 pt-12 pb-8">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <p class="text-2xl font-black text-white mb-2" style="font-family:'Reem Kufi'">أكاديمية السباحة</p>
        <p class="text-sm max-w-md mx-auto mb-8">تعلّم السباحة في بيئة آمنة ومجموعات صغيرة.</p>
        <div class="border-t border-slate-800 pt-6 text-xs text-slate-500">© 2026 أكاديمية السباحة. جميع الحقوق محفوظة.</div>
      </div>
    </footer>`;

    if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .15 });
        document.querySelectorAll('.reveal').forEach(el => io.observe(el));
    } else document.querySelectorAll('.reveal').forEach(el => el.classList.add('in'));
})();

document.addEventListener('click', e => { if (e.target.closest('[data-logout]')) logout(); });
