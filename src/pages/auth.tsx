import { useState } from "react";
import { PasswordInput } from "../components/PasswordInput";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Smartphone, Mail, CheckCircle2, Info, Sparkles, Store } from "lucide-react";
import { useAppStore, type ConsentRecord, type UserRole } from "../lib/store";
import { Btn, Field } from "../components/ui";
import { SellerRegWizard } from "./extras";
import { LEGAL_VERSIONS } from "../data/seed";
import { adminApi } from "../lib/admin-api";

/* ============================================================
   /auth — вход (SMS / email) и регистрация с переключателем
   «Покупатель / Продавец» (самозанятый, ИП, ООО — внутри мастера)

   Кабинет администратора: если в поле «Email или телефон» введён заранее
   разрешённый служебный email, сервер переводит вход в OTP-поток (код на
   почту, 5 минут, одноразовый, при каждом входе). Телефонный вход для
   админских аккаунтов отключён. Публичных упоминаний кабинета нет.
   ============================================================ */
export function AuthPage() {
  const [sp] = useSearchParams();
  const login = useAppStore((s) => s.login);
  const authLogin = useAppStore((s) => s.authLogin);
  const authRegister = useAppStore((s) => s.authRegister);
  const nav = useNavigate();

  const [tab, setTab] = useState<"sms" | "email">("sms");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [emailForm, setEmailForm] = useState({ email: "", password: "" });
  const [regOpen, setRegOpen] = useState(sp.get("mode") === "register");
  const [regTab, setRegTab] = useState<"buyer" | "seller">(sp.get("role") === "seller" ? "seller" : "buyer");
  const [reg, setReg] = useState({ stage: 1, name: "", email: "", phone: "", password: "", tos: false, ai: false, age: "" as "" | "adult" | "minor", styles: [] as string[] });
  const [confirmInfo, setConfirmInfo] = useState<null | { email: string; devUrl?: string }>(null);

  /* ── Кабинет: тихий вход для служебных email (публично не упоминается).
     Поток: страница входа → вкладка «По email» → разрешённый служебный email +
     пароль → сервер распознаёт адрес и выдаёт код (в dev-режиме — фиксированный
     мгновенный код, в проде — одноразовый код на почту) → подтверждение кода. ── */
  const [adminStep, setAdminStep] = useState<"idle" | "code">("idle");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminCode, setAdminCode] = useState("");
  const [adminHint, setAdminHint] = useState("");
  const [fgOpen, setFgOpen] = useState(false);
  const [fgEmail, setFgEmail] = useState("");
  const [fgCode, setFgCode] = useState("");
  const [fgStep, setFgStep] = useState<"email" | "code">("email");
  const [fgNew, setFgNew] = useState("");
  const [fgMsg, setFgMsg] = useState("");
  const [fgBusy, setFgBusy] = useState(false);


  const startAdminOtp = async (): Promise<boolean> => {
    const email = emailForm.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    try {
      const st = await adminApi.loginStart(email, emailForm.password);
      /* Dev-режим (до публикации): пароль — единственный пропуск, код не нужен.
         Сервер сразу выдаёт сессионную cookie → мгновенный тихий вход в кабинет. */
      if (st && st.ok && st.devDirect && st.profile) {
        (window as any).__QF_ADMIN__ = st.profile;
        nav("/admin", { replace: true });
        return true;
      }
      if (st && st.ok) {
        setAdminEmail(email); setAdminStep("code"); setError("");
        setAdminHint(st.devCode
          ? `Код подтверждения: ${st.devCode}. Действует 5 минут.`
          : st.devMode ? "Код отправлен на почту (dev-режим: код показан выше/в консоли сервера). Действует 5 минут." : "На почту отправлен одноразовый код. Действует 5 минут.");
        return true;
      }
    } catch { /* fallthrough */ }
    return false;
  };

  const adminVerify = async () => {
    setError(""); setBusy(true);
    try {
      const v = await adminApi.loginVerify(adminEmail, adminCode.replace(/\D/g, ""));
      setBusy(false);
      if (v && v.ok) {
        /* тихая навигация в кабинет без перезагрузки страницы (исключает мерцание) */
        (window as any).__QF_ADMIN__ = v.profile;
        nav("/admin", { replace: true });
        return;
      }
      if (v && v.error === "new_device") {
        setAdminHint(v.devCode
          ? `Новое устройство. Dev-режим: новый код — ${v.devCode}. Действует 5 минут.`
          : (v.message || "Новое устройство — запрошен новый код. Проверьте почту."));
        setAdminCode(""); return;
      }
      setAdminCode("");
      setError("Не удалось выполнить вход"); /* одна нейтральная ошибка без раскрытия причины */
    } catch { setBusy(false); setError("Не удалось выполнить вход"); }
  };

  const sendCode = () => {
    if (phone.replace(/\D/g, "").length < 10) { setError("Введите номер полностью"); return; }
    setError("");
    setCodeSent(true);
  };
  const verifyCode = () => {
    if (code !== "4242") { setError("Неверный код. Для демо введите 4242"); return; }
    setBusy(true);
    setTimeout(() => {
      login({ id: "u" + Date.now(), name: "Покупатель Quantiform", email: phone + "@starttechpro.ru", phone, role: "buyer" });
      nav("/profile");
    }, 500);
  };

  const emailLogin = async () => {
    if (!emailForm.email.includes("@")) { setError("Проверьте email"); return; }
    /* служебный email кабинета: сервер распознаёт адрес и переводит вход в шаг кода */
    if (await startAdminOtp()) return;
    if (emailForm.password.length < 8) { setError("Введите пароль (минимум 8 символов)"); return; }
    setError("");
    setBusy(true);
    const r = await authLogin(emailForm.email.trim(), emailForm.password);
    if (!r.ok) {
      setBusy(false);
      /* ИСПРАВЛЕНИЕ «МОЛЧАЛИВОГО ВЫБРАСЫВАНИЯ»: локальный фолбэк (демо-хранилище
         qf-demo-pass) срабатывает ТОЛЬКО когда сервер недоступен (error === "server").
         При genuine bad_credentials показываем понятную ошибку — раньше рассинхрон
         локального хранилища и сервера давал ложные входы/выходы в никуда. */
      if (r.error === "server") {
        const emailKey0 = emailForm.email.trim().toLowerCase();
        const vault = JSON.parse(localStorage.getItem("qf-demo-pass") || "{}");
        const localAcc = Object.values(useAppStore.getState().accounts).flat().find((a) => a.email.toLowerCase() === emailKey0);
        if (vault[emailKey0] === emailForm.password && localAcc) {
          useAppStore.getState().login(localAcc, true);
          nav(localAcc.role === "seller" ? "/seller/dashboard" : "/profile");
          return;
        }
        setError("Сервер недоступен. Попробуйте позже.");
        return;
      }
      setError(
        r.message ||
        (r.error === "need_confirm" ? "Email не подтверждён. Проверьте письмо (в dev-режиме ссылка в консоли сервера)."
          : r.error === "bad_credentials" ? "Неверный email или пароль"
          : r.error === "rate_limited" ? "Слишком много попыток входа — подождите немного и попробуйте снова."
          : "Ошибка входа, попробуйте ещё раз"));
      return;
    }
    setBusy(false);
    /* Роль определяется СЕРВЕРНЫМ профилем (authLogin уже активировал нужный
       аккаунт с sellerType из legal_type) — без угадывания по локальному кэшу. */
    nav(r.role === "seller" ? "/seller/dashboard" : "/profile");
  };

    /* ВОССТАНОВЛЕНИЕ ПАРОЛЯ: работает поверх маршрутов /api/auth/forgot и /api/auth/reset.
     Код в dev-режиме печатается в консоли сервера. Существующие флоу не изменены. */
  const fgRequest = async () => {
    if (!fgEmail.includes("@")) { setFgMsg("Проверьте email"); return; }
    setFgBusy(true); setFgMsg("");
    try {
      const r = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: fgEmail.trim().toLowerCase() }) });
      const j = await r.json().catch(() => ({ ok: false, error: "server" }));
      setFgBusy(false);
      if (!r.ok || !j.ok) { setFgMsg(j.error === "bad_email" ? "Проверьте email" : "Ошибка, попробуйте ещё раз"); return; }
      setFgStep("code");
      setFgMsg("Код подтверждения напечатан в консоли сервера — введите 6 цифр ниже.");
    } catch { setFgBusy(false); setFgMsg("Сервер недоступен. Проверьте, что сервер запущен."); }
  };

  const fgSubmit = async () => {
    if (fgCode.replace(/\D/g, "").length !== 6) { setFgMsg("Введите 6-значный код из консоли сервера"); return; }
    if (fgNew.length < 8) { setFgMsg("Пароль должен быть не короче 8 символов"); return; }
    setFgBusy(true); setFgMsg("");
    try {
      const r = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: fgCode.replace(/\D/g, ""), password: fgNew }) });
      const j = await r.json().catch(() => ({ ok: false, error: "server" }));
      setFgBusy(false);
      if (!r.ok || !j.ok) { setFgMsg(j.error === "bad_code" ? "Код неверен или истёк — запросите новый" : j.error === "short_password" ? "Пароль должен быть не короче 8 символов" : "Ошибка, попробуйте ещё раз"); return; }
      setFgMsg("Пароль изменён — введите его в форму выше и войдите.");
      setFgCode("");
      setFgStep("email");
    } catch { setFgBusy(false); setFgMsg("Сервер недоступен. Проверьте, что сервер запущен."); }
  };

const STYLES8 = ["Сканди", "Лофт", "Джапанди", "Неоклассика", "Бохо", "Минимализм", "Прованс", "Эко"];

  /* Реестр согласий (Пункт А): версии фиксируются из LEGAL_VERSIONS на момент
     регистрации, метка времени — текущая. age_consent хранит в поле version
     выбранный вариант («18+» или «14-18 с согласием представителя»). */
  const buildRegConsents = (): ConsentRecord[] => {
    const ts = new Date().toISOString();
    const list: ConsentRecord[] = [
      { document: "buyer_tos", version: LEGAL_VERSIONS.buyer_tos, timestamp: ts },   /* оферта покупателя */
      { document: "privacy", version: LEGAL_VERSIONS.privacy, timestamp: ts },       /* политика персональных данных */
      { document: "age_consent", version: reg.age === "minor" ? "14-18_representative_consent" : "18+", timestamp: ts },
    ];
    if (reg.ai) list.push({ document: "ai_terms", version: LEGAL_VERSIONS.ai_terms, timestamp: ts });
    return list;
  };

  const finishReg = async () => {
    /* Возрастной чек-бокс (Пункт Д): без выбора возрастного согласия регистрация не отправляется */
    if (!reg.age) { setError("Отметьте возрастное согласие"); return; }
    setBusy(true);
    const consents = buildRegConsents();
    const r = await authRegister({ name: reg.name, email: reg.email, password: reg.password, consents });
    /* локальный реестр согласий (persist-хранилище) */
    consents.forEach((c) => useAppStore.getState().addConsent(c));
    { const vk = "qf-demo-pass"; const vv = JSON.parse(localStorage.getItem(vk) || "{}"); vv[reg.email.trim().toLowerCase()] = reg.password; localStorage.setItem(vk, JSON.stringify(vv)); }
    setBusy(false);
    if (!r.ok) {
      setError(r.error === "exists" ? "Такой email уже зарегистрирован — войдите" : r.error === "short_password" ? "Пароль должен быть не короче 8 символов" : "Ошибка регистрации, попробуйте ещё раз");
      setRegOpen(false);
      return;
    }
    // АВТО-ВХОД: если подтверждение не требуется (демо-режим), сразу входим в систему
    /* Сервер возвращает name/email/role опционально — берём значения из формы,
       роль приводим к UserRole (сервер может вернуть произвольную строку). */
    if (r.ok && r.userId && !r.needConfirm) {
      const role: UserRole = r.role === "seller" ? "seller" : "buyer";
      login({ id: r.userId, name: r.name || reg.name.trim(), email: r.email || reg.email.trim(), role });
      nav(role === "seller" ? "/seller/dashboard" : "/profile");
      return;
    }
    
    setConfirmInfo({ email: reg.email, devUrl: r.devConfirmUrl });
  };

  return (
    <div className="max-w-[860px] mx-auto px-4 sm:px-6 py-12">
      {confirmInfo && (
        <div className="qf-glow-hover max-w-[520px] mx-auto bg-surface rounded-2xl shadow-card p-7 mb-8 fade-up text-center">
          <CheckCircle2 size={34} className="text-success mx-auto mb-3" />
          <h2 className="font-display font-bold text-[22px] text-ink mb-2">Письмо отправлено</h2>
          <p className="text-[13.5px] text-ink-soft mb-4">Подтвердите email <b>{confirmInfo.email}</b> по ссылке из письма, затем войдите.</p>
          {confirmInfo.devUrl && (
            <a href={confirmInfo.devUrl} target="_blank" rel="noreferrer" className="inline-block h-11 px-5 rounded-[10px] bg-accent text-ink font-bold leading-[44px] hover:bg-accent-deep hover:text-cream transition-colors">DEV: открыть ссылку подтверждения</a>
          )}
          <div className="mt-4"><Btn variant="ghost" size="sm" onClick={() => { setConfirmInfo(null); setRegOpen(false); }}>Перейти ко входу</Btn></div>
        </div>
      )}
      {!regOpen ? (
        <div className="max-w-[480px] mx-auto fade-up">
          <h1 className="font-display font-bold text-[clamp(26px,3vw,34px)] text-ink mb-2">Вход в Quantiform</h1>
          <p className="text-[14px] text-ink-soft mb-8">Корзина, избранное и бонусы сохранятся в аккаунте.</p>

          <div className="inline-flex bg-line-soft rounded-[12px] p-1.5 mb-7">
            {([["sms", "По телефону", Smartphone], ["email", "По email", Mail]] as const).map(([id, label, Ic]) => (
              <button key={id} onClick={() => { setTab(id); setError(""); }}
                className={`flex items-center gap-2 h-11 px-5 rounded-[10px] text-sm font-bold transition-all duration-200 cursor-pointer ${tab === id ? "bg-dark text-cream shadow-card" : "text-ink-soft hover:text-ink"}`}>
                <Ic size={16} /> {label}
              </button>
            ))}
          </div>

          {tab === "sms" ? (
            <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7 space-y-4">
              <Field label="Номер телефона" required>
                <input className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (___) ___-__-__" inputMode="tel" autoComplete="tel" />
              </Field>
              {codeSent && (
                <Field label="Код из SMS" hint="Демо-код: 4242" required className="fade-up">
                  <input className="field" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="••••" inputMode="numeric" />
                </Field>
              )}
              {error && <p className="text-[13px] font-semibold text-error fade-up">{error}</p>}
              <Btn size="lg" className="w-full" disabled={busy} onClick={codeSent ? verifyCode : sendCode}>
                {busy ? "Входим…" : codeSent ? "Подтвердить код" : "Получить код"}
              </Btn>
              <p className="text-[12px] text-ink-mute text-center">Нажимая кнопку, вы принимаете условия Оферты и Политики конфиденциальности.</p>
            </div>
          ) : adminStep === "code" ? (
            /* OTP-шаг служебного входа: нейтральный, без упоминания кабинета */
            <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7 space-y-4 fade-up">
              <Field label="Код подтверждения" required hint={adminHint}>
                <input className="field tracking-[6px] text-center font-bold text-[20px]" value={adminCode} onChange={(e) => setAdminCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••••" inputMode="numeric" autoComplete="one-time-code" />
              </Field>
              {error && <p className="text-[13px] font-semibold text-error fade-up">{error}</p>}
              <Btn size="lg" className="w-full" disabled={busy || adminCode.length !== 6} onClick={adminVerify}>{busy ? "Проверяем…" : "Подтвердить вход"}</Btn>
              <button onClick={() => startAdminOtp()} className="block mx-auto text-[12.5px] font-semibold text-ink-mute hover:text-ink cursor-pointer">Не получили код — отправить снова</button>
            </div>
          ) : (
            <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7 space-y-4">
              <Field label="Email" required>
                <input className="field" type="email" autoComplete="email" inputMode="email" value={emailForm.email} onChange={(e) => setEmailForm({ ...emailForm, email: e.target.value })} placeholder="anna@mail.ru" />
              </Field>
              <Field label="Пароль" required>
                <PasswordInput autoComplete="current-password" value={emailForm.password} onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })} placeholder="••••••••" />
              </Field>
              {error && <p className="text-[13px] font-semibold text-error fade-up">{error}</p>}
              <Btn size="lg" className="w-full" disabled={busy} onClick={emailLogin}>{busy ? "Входим…" : "Войти"}</Btn>
              {!fgOpen ? (
                <button onClick={() => { setFgOpen(true); setError(""); }} className="block mx-auto text-[12.5px] font-semibold text-ink-mute hover:text-ink cursor-pointer mt-1">Забыли пароль?</button>
              ) : (
                <div className="mt-5 space-y-4 fade-up">
                  <p className="text-[13.5px] font-bold text-ink">Восстановление пароля</p>
                  <Field label="Email" required>
                    <input className="field" type="email" value={fgEmail} onChange={(e) => setFgEmail(e.target.value)} placeholder="anna@mail.ru" />
                  </Field>
                  {fgStep === "code" && (
                    <Field label="Код подтверждения" required hint="6 цифр из консоли сервера — действует 30 минут">
                      <input className="field tracking-[6px] text-center font-bold text-[20px]" value={fgCode} onChange={(e) => setFgCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" inputMode="numeric" autoComplete="one-time-code" />
                    </Field>
                  )}
                  {fgStep === "code" && (
                    <Field label="Новый пароль" required hint="Минимум 8 символов">
                      <PasswordInput autoComplete="new-password" value={fgNew} onChange={(e) => setFgNew(e.target.value)} placeholder="••••••••" />
                    </Field>
                  )}
                  {fgMsg && <p className="text-[13px] font-semibold text-ink-soft fade-up">{fgMsg}</p>}
                  {fgStep === "email" ? (
                    <Btn size="lg" className="w-full" disabled={fgBusy} onClick={fgRequest}>{fgBusy ? "Отправляем…" : "Получить код подтверждения"}</Btn>
                  ) : (
                    <Btn size="lg" className="w-full" disabled={fgBusy || fgCode.length !== 6} onClick={fgSubmit}>{fgBusy ? "Сохраняем…" : "Сменить пароль"}</Btn>
                  )}
                  {fgStep === "code" && (
                    <button onClick={() => { setFgStep("email"); setFgCode(""); setFgMsg(""); }} className="block mx-auto text-[12.5px] font-semibold text-ink-mute hover:text-ink cursor-pointer">Изменить email и получить код заново</button>
                  )}
                  <button onClick={() => { setFgOpen(false); setFgMsg(""); setFgStep("email"); }} className="block mx-auto text-[12.5px] font-semibold text-ink-mute hover:text-ink cursor-pointer">Вернуться ко входу</button>
                </div>
              )}

            </div>
          )}

          <div className="text-center mt-7 space-y-2.5">
            <p className="text-[13.5px] text-ink-soft">
              Нет аккаунта?{" "}
              <button onClick={() => { setRegOpen(true); setRegTab("buyer"); setError(""); }} className="font-bold text-accent-deep hover:text-accent cursor-pointer underline">Зарегистрироваться</button>
            </p>
            <button onClick={() => { setRegOpen(true); setRegTab("seller"); setError(""); }} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-mute hover:text-ink transition-colors cursor-pointer">
              <Store size={14} /> Я продавец → регистрация мастерской
            </button>
          </div>
        </div>
      ) : (
        <div className="fade-up">
          <div className="flex items-center justify-center mb-8">
            <div className="inline-flex bg-line-soft rounded-[14px] p-1.5">
              {([["buyer", "Покупатель"], ["seller", "Продавец"]] as const).map(([id, label]) => (
                <button key={id} onClick={() => setRegTab(id)}
                  className={`h-12 px-8 rounded-[10px] text-[14px] font-bold transition-all duration-200 cursor-pointer ${regTab === id ? "bg-dark text-cream shadow-card" : "text-ink-soft hover:text-ink"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {regTab === "seller" ? (
            <SellerRegWizard embedded />
          ) : (
            <div className="max-w-[520px] mx-auto">
              <div className="flex items-center gap-2 mb-7">
                {[1, 2, 3, 4].map((s) => (
                  <span key={s} className={`h-1.5 rounded-full transition-all duration-300 flex-1 ${s <= reg.stage ? "bg-accent" : "bg-line-soft"}`} />
                ))}
              </div>

              {reg.stage === 1 && (
                <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7 space-y-4">
                  <h1 className="font-display font-bold text-[24px] text-ink">Создайте аккаунт</h1>
                  <Field label="Имя" required><input className="field" value={reg.name} onChange={(e) => setReg({ ...reg, name: e.target.value })} placeholder="Анна" /></Field>
                  <Field label="Email" required><input className="field" type="email" autoComplete="email" inputMode="email" value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} placeholder="anna@mail.ru" /></Field>
                  <Field label="Телефон"><input className="field" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} placeholder="+7 (___) ___-__-__" /></Field>
                  <Field label="Пароль" required hint="Минимум 8 символов"><PasswordInput autoComplete="new-password" value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} placeholder="••••••••" /></Field>
                  <label className="flex items-start gap-3 cursor-pointer select-none pt-1">
                    <input type="checkbox" checked={reg.tos} onChange={(e) => setReg({ ...reg, tos: e.target.checked })} className="mt-0.5" />
                    <span className="text-[13px] text-ink-soft leading-relaxed">
                      Я принимаю условия <Link to="/legal/buyer_tos" className="font-bold text-accent-deep underline">Оферты</Link> и <Link to="/legal/privacy" className="font-bold text-accent-deep underline">Политики конфиденциальности</Link> <span className="text-error">*</span>
                    </span>
                  </label>
                  {/* Пункт Д: обязательный возрастной чек-бокс — без выбора регистрация не отправляется */}
                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input type="radio" name="age_consent" checked={reg.age === "adult"} onChange={() => setReg({ ...reg, age: "adult" })} className="mt-0.5" />
                      <span className="text-[13px] text-ink-soft leading-relaxed">Мне исполнилось 18 лет <span className="text-error">*</span></span>
                    </label>
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input type="radio" name="age_consent" checked={reg.age === "minor"} onChange={() => setReg({ ...reg, age: "minor" })} className="mt-0.5" />
                      <span className="text-[13px] text-ink-soft leading-relaxed">Мне от 14 до 18 лет, есть согласие законного представителя <span className="text-error">*</span></span>
                    </label>
                  </div>
                  <Btn size="lg" className="w-full" disabled={!reg.tos || !reg.age || reg.name.trim().length < 2 || !reg.email.includes("@") || reg.password.length < 8}
                    onClick={() => setReg({ ...reg, stage: 2 })}>
                    Продолжить
                  </Btn>
                </div>
              )}

              {reg.stage === 2 && (
                <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7">
                  <h1 className="font-display font-bold text-[24px] text-ink mb-1.5">Что вам нравится?</h1>
                  <p className="text-[13.5px] text-ink-soft mb-6">AI-дизайнер будет учитывать это в подборках.</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {["Декор и дом", "Одежда и обувь", "Аксессуары", "Техника", "Фурнитура", "Быт и сад", "Красота", "Хобби"].map((c) => (
                      <label key={c} className="flex items-center gap-2.5 border border-line rounded-xl px-4 py-3 cursor-pointer hover:border-dark transition-colors text-[13.5px] font-semibold text-ink">
                        <input type="checkbox" defaultChecked /> {c}
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-3 mt-7">
                    <Btn variant="outline" className="flex-1" onClick={() => setReg({ ...reg, stage: 1 })}>Назад</Btn>
                    <Btn className="flex-1" onClick={() => setReg({ ...reg, stage: 3 })}>Дальше</Btn>
                  </div>
                </div>
              )}

              {reg.stage === 3 && (
                <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7">
                  <h1 className="font-display font-bold text-[24px] text-ink mb-1.5">Ваш стиль</h1>
                  <p className="text-[13.5px] text-ink-soft mb-6">Выберите хотя бы два направления.</p>
                  <div className="flex flex-wrap gap-2">
                    {STYLES8.map((s) => {
                      const on = reg.styles.includes(s);
                      return (
                        <button key={s} onClick={() => setReg({ ...reg, styles: on ? reg.styles.filter((x) => x !== s) : [...reg.styles, s] })}
                          className={`px-4 min-h-[44px] rounded-full text-[13px] font-bold transition-all duration-200 cursor-pointer ${on ? "bg-dark text-cream" : "bg-line-soft text-ink-soft hover:bg-line"}`}>
                          {s}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-3 mt-7">
                    <Btn variant="outline" className="flex-1" onClick={() => setReg({ ...reg, stage: 2 })}>Назад</Btn>
                    <Btn className="flex-1" disabled={reg.styles.length < 2} onClick={() => setReg({ ...reg, stage: 4 })}>Дальше</Btn>
                  </div>
                </div>
              )}

              {reg.stage === 4 && (
                <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-7 text-center">
                  <span className="inline-flex w-16 h-16 rounded-full bg-ai-soft text-ai items-center justify-center mb-5"><Sparkles size={30} /></span>
                  <h1 className="font-display font-bold text-[24px] text-ink mb-2">Персональные рекомендации</h1>
                  <p className="text-[13.5px] text-ink-soft leading-relaxed max-w-sm mx-auto mb-5">
                    Мы подберём товары под стили «{reg.styles.join("», «")}» и ваши интересы.
                    AI-персонализацию можно включить прямо сейчас.
                  </p>
                  <div className="text-left mb-6">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input type="checkbox" checked={reg.ai} onChange={(e) => setReg({ ...reg, ai: e.target.checked })} className="mt-0.5" />
                      <span className="text-[13px] text-ink-soft flex items-start gap-1.5">
                        <Info size={15} className="text-ai shrink-0 mt-0.5" /> Разрешаю использовать данные для AI-персонализации (необязательно)
                      </span>
                    </label>
                  </div>
                  <div className="flex gap-3">
                    <Btn variant="outline" className="flex-1" onClick={() => setReg({ ...reg, stage: 3 })}>Назад</Btn>
                    <Btn className="flex-1" disabled={busy} onClick={finishReg}>{busy ? "Создаём аккаунт…" : "Зарегистрироваться"}</Btn>
                  </div>
                </div>
              )}

              <p className="text-center mt-6 text-[13.5px] text-ink-soft">
                Уже есть аккаунт?{" "}
                <button onClick={() => setRegOpen(false)} className="font-bold text-accent-deep hover:text-accent cursor-pointer underline">Войти</button>
              </p>
            </div>
          )}
        </div>
      )}

      {busy && tab === "sms" && codeSent && (
        <p className="flex items-center justify-center gap-2 text-[13px] font-semibold text-[#4d7327] mt-5 fade-up">
          <CheckCircle2 size={16} /> Проверяем код…
        </p>
      )}
    </div>
  );
}
