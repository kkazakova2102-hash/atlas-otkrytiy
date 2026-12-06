(function () {
  "use strict";
  const D = window.DICT, R = D.RULES;
  const CLIPS = (window.DICT_AUDIO && window.DICT_AUDIO.clips) || {};
  const host = document.getElementById("dictanty-root");
  if (!host) return;
  const BASE = (document.currentScript && document.currentScript.src ? document.currentScript.src : new URL("./dictanty/app.js", document.baseURI).href).replace(/[^/]*$/, "");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<link rel="stylesheet" href="' + BASE + 'style.css?v=2"><div id="app" class="dk"></div>';
  const app = shadow.getElementById("app");
  let cur = "/";
  let firstRoute = true;
  let runId = 0;

  /* ---------- утилиты ---------- */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      e.append(c.nodeType ? c : document.createTextNode(c));
    }
    return e;
  }
  const ICONS = {
    slovar: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    zritelnyj: '<path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    preduprezhdayushchij: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.700c.600.500 1 1.300 1 2.300h6c0-1 .400-1.800 1-2.300A7 7 0 0 0 12 2z"/>',
    vyborochnyj: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.300-4.300"/>',
    raspredelitelnyj: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>',
    kommentirovannyj: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    obyasnitelnyj: '<circle cx="12" cy="12" r="10"/><path d="M9.100 9a3 3 0 0 1 5.800 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
    tvorcheskij: '<path d="M17 3a2.800 2.800 0 0 1 4 4L7.500 20.500 2 22l1.500-5.500z"/>',
    kontrolnyj: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    vpr: '<circle cx="12" cy="8" r="6"/><path d="M15.500 12.900 17 22l-5-3-5 3 1.500-9.100"/>',
    sound: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.500 8.500a5 5 0 0 1 0 7"/><path d="M18.500 5.500a9 9 0 0 1 0 13"/>',
    paper: '<path d="M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6z"/><path d="M6 2v20"/><path d="M10 8h6"/><path d="M10 12h6"/><path d="M10 16h4"/><path d="M3 6h3"/><path d="M3 12h3"/><path d="M3 18h3"/>',
    screen: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6"/>',
    star: '<path d="m12 2.500 2.900 6 6.600.900-4.800 4.600 1.200 6.500L12 17.400 6.100 20.500l1.200-6.500L2.500 9.400l6.600-.900z"/>'
  };
  const icon = (name, cls) => h("span", { class: "ic " + (cls || ""), "aria-hidden": "true", html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || "") + "</svg>" });
  const strip = (raw) => raw.replace(/\{([^|}]+)\|[^}]+\}/g, "$1");
  const sentences = (raw) => raw.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  const countWords = (t) => (t.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || []).length;
  const letters = (t) => (t.match(/\p{L}/gu) || []).length;
  const marksOf = (raw) => {
    const out = [], re = /\{([^|}]+)\|([^}]+)\}/g;
    let m;
    while ((m = re.exec(raw))) out.push({ word: m[1], rule: m[2] });
    return out;
  };
  const shuffle = (a) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const ls = {
    get(k, d) { try { const v = localStorage.getItem("dict4:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("dict4:" + k, JSON.stringify(v)); } catch (e) { /* без сохранения */ } }
  };
  const store = {
    get() { return ls.get("stars", {}); },
    set(k, v) { const b = this.get(); if (b[k] == null || v > b[k]) { b[k] = v; ls.set("stars", b); } }
  };
  let mode = ls.get("mode", "paper") === "screen" ? "screen" : "paper";
  let tempo = [0, 1, 2].includes(ls.get("tempo", 1)) ? ls.get("tempo", 1) : 1;
  const isPaper = () => mode === "paper";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- голос: записанные фразы, запасной вариант — голос устройства ---------- */
  const Voice = {
    el: null, done: null,
    synthOk: "speechSynthesis" in window && "SpeechSynthesisUtterance" in window,
    synthVoice: null,
    recorded: Object.keys(CLIPS).length > 0,
    init() {
      if (!this.synthOk) return;
      const pick = () => { this.synthVoice = speechSynthesis.getVoices().find((v) => /^ru/i.test(v.lang)) || null; };
      pick();
      speechSynthesis.onvoiceschanged = pick;
    },
    has(text) { return !!CLIPS[text]; },
    say(text, slow) {
      const id = CLIPS[text];
      return id ? this.clip(id, slow).then((ok) => ok || this.synth(text, slow)) : this.synth(text, slow);
    },
    clip(id, slow) {
      return new Promise((res) => {
        if (!this.el) { this.el = new Audio(); this.el.preload = "auto"; }
        const a = this.el;
        let fin = false;
        const end = (ok) => { if (fin) return; fin = true; a.onended = a.onerror = null; this.done = null; res(ok); };
        this.done = () => end(true);
        a.onended = () => end(true);
        a.onerror = () => end(false);
        a.src = BASE + "audio/" + id + ".mp3";
        a.playbackRate = slow ? 0.9 : 1;
        const p = a.play();
        if (p && p.catch) p.catch(() => end(false));
      });
    },
    synth(text, slow) {
      return new Promise((res) => {
        if (!this.synthOk) return res(false);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "ru-RU";
        if (this.synthVoice) u.voice = this.synthVoice;
        u.rate = slow ? 0.7 : 0.9;
        u.onend = () => res(true);
        u.onerror = () => res(false);
        speechSynthesis.speak(u);
      });
    },
    preload(text) { const id = CLIPS[text]; if (id) { const l = new Audio(); l.preload = "auto"; l.src = BASE + "audio/" + id + ".mp3"; } },
    stop() {
      if (this.el) { try { this.el.pause(); } catch (e) { /* нет звука */ } }
      if (this.done) this.done();
      if (this.synthOk) speechSynthesis.cancel();
    }
  };
  Voice.init();

  /* пауза с обратным отсчётом; skip() завершает её досрочно */
  let skipWait = null;
  function pause(ms, onTick, myRun) {
    return new Promise((res) => {
      const t0 = Date.now();
      const fin = () => { clearInterval(iv); skipWait = null; if (onTick) onTick(0); res(); };
      const iv = setInterval(() => {
        const left = ms - (Date.now() - t0);
        if (myRun !== runId || left <= 0) fin();
        else if (onTick) onTick(left);
      }, 200);
      skipWait = fin;
      if (onTick) onTick(ms);
    });
  }
  const writeMs = (text) => Math.max(3500, letters(text) * (isPaper() ? [1050, 780, 520][tempo] : [420, 280, 170][tempo]) + 1200);

  /* ---------- разбор и сравнение набранного текста ---------- */
  function tok(text) {
    const out = [];
    for (const part of text.replace(/\s+/g, " ").trim().split(" ")) {
      if (!part) continue;
      const m = part.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}-]*[\p{L}\p{N}]|[\p{L}\p{N}])([^\p{L}\p{N}]*)$/u);
      if (m) out.push({ w: m[2], lead: m[1], trail: m[3] });
      else if (out.length) out[out.length - 1].trail += part;
    }
    return out;
  }
  const key = (w) => w.replace(/ё/g, "е").replace(/Ё/g, "Е");
  const pn = (s) => s.replace(/\s/g, "").replace(/[«»„“”"']/g, "").replace(/[–−-]/g, "—").replace(/\.{3}/g, "…");

  function diffTokens(a, b) {
    const n = a.length, m = b.length;
    const L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i][j] = key(a[i].w) === key(b[j].w) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ops = [];
    let i = 0, j = 0, dels = [], inss = [];
    const flush = () => {
      const k = Math.min(dels.length, inss.length);
      for (let x = 0; x < k; x++) ops.push({ t: "sub", o: dels[x], s: inss[x] });
      for (let x = k; x < dels.length; x++) ops.push({ t: "del", o: dels[x] });
      for (let x = k; x < inss.length; x++) ops.push({ t: "ins", s: inss[x] });
      dels = []; inss = [];
    };
    while (i < n || j < m) {
      if (i < n && j < m && key(a[i].w) === key(b[j].w)) { flush(); ops.push({ t: "ok", o: a[i], s: b[j] }); i++; j++; }
      else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) { dels.push(a[i]); i++; }
      else { inss.push(b[j]); j++; }
    }
    flush();
    return ops;
  }
  function evaluate(orig, student) {
    const ops = diffTokens(tok(orig), tok(student));
    let o = 0, p = 0;
    ops.forEach((x) => {
      if (x.t === "ok") { if (pn(x.o.trail) !== pn(x.s.trail)) { p++; x.punct = true; } }
      else o++;
    });
    return { ops, o, p, grade: gradeOf(o, p) };
  }
  function gradeOf(o, p) {
    if (o + p === 0) return 5;
    if (o <= 2 && p <= 2 && o + p <= 3) return 4;
    if (o + p <= 5) return 3;
    return 2;
  }
  const byErr = (err, a, b) => (err === 0 ? 5 : err <= a ? 4 : err <= b ? 3 : 2);
  const gradeWords = { 5: "Отлично", 4: "Хорошо", 3: "Есть над чем поработать", 2: "Повтори правила и попробуй ещё раз" };
  const starsOf = (grade) => Math.max(0, grade - 2);

  function stars(n, max) {
    const box = h("span", { class: "stars", role: "img", "aria-label": "Звёзд: " + n + " из " + (max || 3) });
    for (let i = 0; i < (max || 3); i++) box.append(icon("star", i < n ? "on" : "off"));
    return box;
  }
  function gradeCard(grade, lines, title) {
    return h("div", { class: "result g" + grade },
      title ? h("h3", null, title) : null,
      h("div", { class: "grade" }, h("span", { class: "gnum" }, String(grade)), h("div", null, h("div", { class: "gtxt" }, gradeWords[grade]), stars(starsOf(grade)))),
      lines ? h("ul", { class: "stats" }, lines.map((l) => h("li", null, l))) : null);
  }
  function renderDiff(ops) {
    const box = h("p", { class: "diff" });
    ops.forEach((x) => {
      let n;
      if (x.t === "ok") n = h("span", { class: x.punct ? "d-punct" : "d-ok", title: x.punct ? "Проверь знаки препинания" : null }, x.o.lead + x.o.w + x.o.trail);
      else if (x.t === "sub") n = h("span", { class: "d-err" }, h("del", null, x.s.w), " ", h("b", null, x.o.w), x.o.trail);
      else if (x.t === "del") n = h("span", { class: "d-miss", title: "Слово пропущено" }, "[пропущено: " + x.o.w + "]");
      else n = h("del", { class: "d-extra", title: "Лишнее слово" }, x.s.w);
      box.append(n, " ");
    });
    return box;
  }
  const diffLegend = () => h("p", { class: "legend" }, h("span", { class: "d-err" }, "красным"), " — слово записано неверно (зачёркнуто твоё, жирным — верное), ",
    h("span", { class: "d-miss" }, "пропущено"), ", ", h("del", { class: "d-extra" }, "лишнее"), ", ", h("span", { class: "d-punct" }, "оранжевым"), " — знак препинания.");
  function resultBlock(res, label) {
    const b = gradeCard(res.grade, ["Орфографических ошибок: " + res.o, "Пунктуационных ошибок: " + res.p], label);
    b.append(diffLegend(), renderDiff(res.ops));
    return b;
  }
  function explainList(raw, open) {
    const ms = marksOf(raw);
    if (!ms.length) return null;
    const seen = new Set();
    const ul = h("ul", { class: "explain" });
    ms.forEach((m) => {
      const k = m.word + m.rule;
      if (seen.has(k)) return;
      seen.add(k);
      ul.append(h("li", null, h("b", null, m.word), " — ", R[m.rule].name + ". ", h("span", { class: "tip" }, R[m.rule].tip)));
    });
    return h("details", { class: "box", open: open !== false }, h("summary", null, "Орфограммы в тексте и как их проверять"), ul);
  }
  function normAns(s) {
    return s.toLowerCase().replace(/ё/g, "е").replace(/[«»"]/g, "").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  }
  function stepper(label, max) {
    let v = 0;
    const out = h("output", { class: "st-val", "aria-live": "polite" }, "0");
    const set = (n) => { v = Math.max(0, Math.min(max || 30, n)); out.textContent = String(v); };
    const el = h("div", { class: "stepper" }, h("span", { class: "st-label" }, label),
      h("button", { class: "st-btn", type: "button", "aria-label": label + ": меньше", onclick: () => set(v - 1) }, "−"), out,
      h("button", { class: "st-btn", type: "button", "aria-label": label + ": больше", onclick: () => set(v + 1) }, "+"));
    el.value = () => v;
    return el;
  }
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const DAYS = ["Первое", "Второе", "Третье", "Четвёртое", "Пятое", "Шестое", "Седьмое", "Восьмое", "Девятое", "Десятое", "Одиннадцатое", "Двенадцатое", "Тринадцатое", "Четырнадцатое", "Пятнадцатое", "Шестнадцатое", "Семнадцатое", "Восемнадцатое", "Девятнадцатое", "Двадцатое", "Двадцать первое", "Двадцать второе", "Двадцать третье", "Двадцать четвёртое", "Двадцать пятое", "Двадцать шестое", "Двадцать седьмое", "Двадцать восьмое", "Двадцать девятое", "Тридцатое", "Тридцать первое"];
  const todayWords = () => { const d = new Date(); return DAYS[d.getDate() - 1] + " " + MONTHS[d.getMonth()] + "."; };

  /* образец оформления записи в тетради */
  function paperHead(kind, title, extra) {
    if (!isPaper()) return null;
    return h("div", { class: "box nb" },
      h("h3", null, "Оформи запись в тетради"),
      h("div", { class: "paper sample", "aria-label": "Образец оформления" },
        h("p", { class: "pc" }, todayWords()),
        h("p", { class: "pc" }, kind),
        title ? h("p", { class: "pc" }, title) : null),
      h("p", { class: "note" }, extra || "Отступи от предыдущей работы две строки. Число, вид работы и название пиши посередине строки, текст начинай с красной строки."));
  }
  /* текст-образец на «тетрадном листе» */
  function refText(raw, withMarks) {
    const box = h("div", { class: "paper" });
    raw.split("\n").forEach((par) => {
      const p = h("p", { class: "pp" });
      par.split(/(\{[^|}]+\|[^}]+\})/).forEach((seg) => {
        const m = seg.match(/^\{([^|}]+)\|([^}]+)\}$/);
        if (m) p.append(withMarks && R[m[2]] ? h("mark", { title: R[m[2]].name }, m[1]) : m[1]);
        else p.append(seg);
      });
      box.append(p);
    });
    return box;
  }

  /* ---------- плеер диктовки ---------- */
  function tempoPicker() {
    const sel = h("select", { class: "tempo", "aria-label": "Темп диктовки", onchange: (e) => { tempo = +e.target.value; ls.set("tempo", tempo); } },
      ["Медленно", "Обычный темп", "Быстро"].map((n, i) => h("option", { value: i, selected: i === tempo }, n)));
    return sel;
  }
  function chunksOf(s, plain) {
    if (plain) return [s];
    const c = D.chunk(s);
    return c.length > 1 && c.every((x) => Voice.has(x) || !Voice.has(s)) ? c : [s];
  }
  /* opts: plain — не делить на отрезки; onDone(text|null) — после диктовки; doneLabel */
  function player(t, opts) {
    opts = opts || {};
    const sents = sentences(strip(t.raw));
    let idx = -1, busy = false;
    const myRun = runId;
    const alive = () => myRun === runId;
    const phase = h("div", { class: "ph-label" }, "Готовы?");
    const line = h("div", { class: "ph-line", role: "status", "aria-live": "polite" }, "Нажми «Послушать весь текст».");
    const count = h("div", { class: "ph-count" });
    const bar = h("div", { class: "bar" }, h("i"));
    const eq = h("div", { class: "eq", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
    const ta = isPaper() ? null : h("textarea", { class: "lined", rows: 9, placeholder: "Записывай здесь под диктовку…", spellcheck: "false", autocomplete: "off", autocapitalize: "off", "aria-label": "Твоя запись диктанта" });
    const bAll = h("button", { class: "btn primary" }, "1. Послушать весь текст");
    const bSent = h("button", { class: "btn" }, "2. Начать диктовку");
    const bAgain = h("button", { class: "btn ghost", disabled: true }, "Повторить");
    const bSkip = h("button", { class: "btn ghost", disabled: true }, "Не ждать");
    const bFinal = h("button", { class: "btn", disabled: true }, "3. Чтение для проверки");
    const bStop = h("button", { class: "btn ghost" }, "Стоп");
    const bDone = h("button", { class: "btn primary" }, opts.doneLabel || (isPaper() ? "Открыть образец и проверить" : "Проверить"));
    const card = h("div", { class: "stagecard" }, h("div", { class: "ph-top" }, eq, phase, count), line, bar);

    function setPhase(name, text, talking) {
      phase.textContent = name;
      if (text != null) line.textContent = text;
      card.dataset.talk = talking ? "1" : "";
    }
    function prog() {
      bar.firstChild.style.width = Math.round(((idx + 1) / sents.length) * 100) + "%";
      count.textContent = idx >= 0 ? "Предложение " + (idx + 1) + " из " + sents.length : "";
    }
    function lock(v) { busy = v; [bAll, bSent, bAgain, bFinal].forEach((b) => (b.dataset.busy = v ? "1" : "")); bSkip.disabled = !v; }
    async function say(text, slow) {
      if (!alive()) return;
      card.dataset.talk = "1";
      const ok = await Voice.say(text, slow);
      card.dataset.talk = "";
      if (!ok && alive()) { line.textContent = text; await sleep(Math.min(7000, 1500 + text.length * 70)); }
    }
    const tick = (label) => (left) => { if (alive()) line.textContent = left > 0 ? label + " Осталось " + Math.ceil(left / 1000) + " с." : label; };
    async function dictate() {
      if (busy) return;
      lock(true);
      const s = sents[idx];
      prog();
      if (idx + 1 < sents.length) Voice.preload(sents[idx + 1]);
      setPhase("Слушаем", "Послушай предложение целиком. Пока не пиши.");
      await say(s);
      if (!alive()) return;
      await pause(900, null, myRun);
      const parts = chunksOf(s, opts.plain);
      for (let k = 0; k < parts.length; k++) {
        if (!alive()) return;
        setPhase("Пишем", parts.length > 1 ? "Записывай. Часть " + (k + 1) + " из " + parts.length + "." : "Записывай предложение.");
        await say(parts[k], true);
        if (!alive()) return;
        await pause(writeMs(parts[k]), tick(parts.length > 1 ? "Записывай. Часть " + (k + 1) + " из " + parts.length + "." : "Записывай предложение."), myRun);
      }
      if (!alive()) return;
      setPhase("Проверяем", "Проверь предложение: слушай и следи по своей записи.");
      await say(s);
      if (!alive()) return;
      lock(false);
      bAgain.disabled = false;
      const last = idx + 1 >= sents.length;
      bSent.textContent = last ? "Диктовка закончена" : "Следующее предложение";
      bSent.disabled = last;
      bFinal.disabled = !last;
      bSent.classList.toggle("primary", !last);
      bFinal.classList.toggle("primary", last);
      setPhase(last ? "Все предложения записаны" : "Готово", last ? "Нажми «3. Чтение для проверки»." : "Нажми «Следующее предложение».");
    }
    bAll.onclick = async () => {
      if (busy) return;
      lock(true);
      setPhase("Слушаем", "Слушай весь текст внимательно. Пока не пиши.");
      for (let i = 0; i < sents.length; i++) { if (!alive()) return; await say(sents[i]); await pause(450, null, myRun); }
      if (!alive()) return;
      lock(false);
      bAll.classList.remove("primary"); bSent.classList.add("primary");
      setPhase("Готовы писать", "Теперь нажми «2. Начать диктовку».");
    };
    bSent.onclick = () => { if (busy || idx + 1 >= sents.length) return; idx++; bAll.classList.remove("primary"); dictate(); };
    bAgain.onclick = () => { if (!busy && idx >= 0) dictate(); };
    bSkip.onclick = () => { if (skipWait) skipWait(); };
    bFinal.onclick = async () => {
      if (busy) return;
      lock(true);
      for (let i = 0; i < sents.length; i++) {
        if (!alive()) return;
        idx = i; prog();
        setPhase("Самопроверка", "Слушай и проверяй свою запись.");
        await say(sents[i]);
        if (!alive()) return;
        await pause(isPaper() ? 3500 + letters(sents[i]) * 90 : 2200 + letters(sents[i]) * 40, tick("Проверяй предложение."), myRun);
      }
      if (!alive()) return;
      lock(false);
      bFinal.classList.remove("primary");
      setPhase("Диктант записан", isPaper() ? "Проверь работу ещё раз сам. Затем открой образец." : "Проверь запись ещё раз и нажми «Проверить».");
    };
    bStop.onclick = () => { Voice.stop(); if (skipWait) skipWait(); };
    bDone.onclick = () => {
      if (ta && !ta.value.trim()) { line.textContent = "Сначала запиши текст."; return; }
      Voice.stop();
      opts.onDone(ta ? ta.value : null, ta);
    };
    return h("div", { class: "player" }, card,
      h("div", { class: "pl-btns" }, bAll, bSent, bFinal),
      h("div", { class: "pl-btns small" }, bAgain, bSkip, bStop, h("label", { class: "tempo-l" }, "Темп: ", tempoPicker())),
      !Voice.recorded ? h("p", { class: "note warn" }, "Записанный голос не загрузился, поэтому читает голос устройства.") : null,
      ta, h("div", { class: "pl-btns" }, bDone));
  }

  /* самопроверка работы, написанной в тетради */
  function selfCheck(t, onGrade, opts) {
    opts = opts || {};
    let marks = true;
    const holder = h("div");
    const draw = () => { holder.innerHTML = ""; holder.append(refText(t.raw, marks)); };
    draw();
    const so = stepper("Орфографические ошибки"), sp = stepper("Пунктуационные ошибки");
    const out = h("div");
    const btn = h("button", { class: "btn primary", onclick: () => {
      const o = so.value(), p = sp.value(), g = gradeOf(o, p);
      out.innerHTML = "";
      out.append(gradeCard(g, ["Орфографических ошибок: " + o, "Пунктуационных ошибок: " + p]), workOnErrors(t.raw));
      onGrade(g, o, p, out);
      out.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } }, opts.btn || "Узнать отметку");
    const el = h("div", { class: "results" },
      h("h3", null, "Проверка по образцу"),
      h("ol", { class: "steps" },
        h("li", null, "Возьми карандаш. Читай образец по одному предложению и сверяй со своей записью по слогам."),
        h("li", null, "Ошибку зачеркни и надпиши сверху верную букву. Пропущенный или лишний знак препинания отметь на полях."),
        h("li", null, "Посчитай ошибки и отметь их количество ниже. Можно поменяться тетрадями с соседом.")),
      h("p", null, h("label", { class: "chk" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { marks = e.target.checked; draw(); } }), " Подсветить орфограммы")),
      holder,
      h("div", { class: "counters" }, so, sp),
      opts.noBtn ? null : h("p", null, btn), out);
    el.read = () => ({ o: so.value(), p: sp.value() });
    return el;
  }
  function workOnErrors(raw) {
    const rules = [...new Set(marksOf(raw).map((m) => m.rule))].filter((k) => R[k]);
    if (!rules.length) return h("span");
    const memo = h("div", { class: "tipbox", role: "status" }, "Выбери правило, на которое была ошибка.");
    return h("div", { class: "box" }, h("h3", null, "Работа над ошибками"),
      h("p", { class: "note" }, "Выпиши слово верно, подчеркни орфограмму, запиши проверочное слово и ещё два слова на это правило."),
      h("div", { class: "pool flat" }, rules.map((k) => h("button", { class: "chip", onclick: (e) => {
        [...e.target.parentNode.children].forEach((c) => c.classList.remove("sel"));
        e.target.classList.add("sel");
        memo.innerHTML = "";
        memo.append(h("b", null, R[k].name + ". "), R[k].tip);
      } }, R[k].name))), memo);
  }

  /* диктовка отдельных слов для записи в тетрадь */
  function wordDictation(words, onEnd) {
    const myRun = runId;
    let i = -1, stopped = false;
    const line = h("div", { class: "ph-line", role: "status", "aria-live": "polite" }, "Нажми «Начать», когда тетрадь готова.");
    const phase = h("div", { class: "ph-label" }, "Готовы?");
    const count = h("div", { class: "ph-count" });
    const bar = h("div", { class: "bar" }, h("i"));
    const card = h("div", { class: "stagecard" }, h("div", { class: "ph-top" }, h("div", { class: "eq", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")), phase, count), line, bar);
    const bGo = h("button", { class: "btn primary" }, "Начать");
    const bRep = h("button", { class: "btn ghost", disabled: true }, "Повторить слово");
    const bSkip = h("button", { class: "btn ghost", disabled: true }, "Не ждать");
    async function sayWord() {
      card.dataset.talk = "1";
      const ok = await Voice.say(words[i], true);
      card.dataset.talk = "";
      if (!ok && myRun === runId) line.textContent = "Слово на экране: " + words[i];
    }
    async function run() {
      bGo.disabled = true; bRep.disabled = false; bSkip.disabled = false;
      while (++i < words.length) {
        if (myRun !== runId || stopped) return;
        phase.textContent = "Пишем";
        count.textContent = "Слово " + (i + 1) + " из " + words.length;
        bar.firstChild.style.width = Math.round(((i + 1) / words.length) * 100) + "%";
        line.textContent = "Слушай и записывай.";
        await sayWord();
        if (myRun !== runId) return;
        await pause(writeMs(words[i]) + 1500, (left) => { if (left > 0 && !line.textContent.startsWith("Слово на экране")) line.textContent = "Записывай. Осталось " + Math.ceil(left / 1000) + " с."; }, myRun);
      }
      if (myRun !== runId) return;
      phase.textContent = "Готово";
      line.textContent = "Все слова продиктованы. Проверь запись.";
      bRep.disabled = true; bSkip.disabled = true;
      onEnd();
    }
    bGo.onclick = run;
    bRep.onclick = () => { if (i >= 0 && i < words.length) sayWord(); };
    bSkip.onclick = () => { if (skipWait) skipWait(); };
    return h("div", { class: "player" }, card, h("div", { class: "pl-btns" }, bGo, bRep, bSkip, h("label", { class: "tempo-l" }, "Темп: ", tempoPicker())));
  }

  /* викторина «объясни орфограмму» */
  function commentQuiz(marks, onDone, ctx) {
    let i = 0, right = 0;
    const box = h("div", { class: "quiz" });
    function show() {
      box.innerHTML = "";
      if (i >= marks.length) { onDone(right, marks.length); return; }
      const m = marks[i];
      const others = shuffle(Object.keys(R).filter((k) => k !== m.rule)).slice(0, 3);
      const opts = shuffle([m.rule, ...others]);
      const fb = h("div", { class: "fb", role: "status" });
      box.append(
        h("p", { class: "q-prog" }, "Слово " + (i + 1) + " из " + marks.length),
        h("p", { class: "q-word" }, m.word),
        ctx && m.sentence ? h("p", { class: "q-ctx" }, m.sentence) : null,
        h("p", null, "Какая здесь орфограмма?"),
        h("div", { class: "opts" }, opts.map((k) => h("button", {
          class: "btn opt", "data-k": k,
          onclick: (ev) => {
            if (fb.dataset.done) return;
            fb.dataset.done = "1";
            const ok = k === m.rule;
            if (ok) right++;
            ev.currentTarget.classList.add(ok ? "good" : "bad");
            [...ev.currentTarget.parentNode.children].forEach((b) => { if (b.dataset.k === m.rule) b.classList.add("good"); });
            fb.append(h("p", { class: ok ? "ok" : "no" }, ok ? "Верно. " : "Не совсем. Правильно: " + R[m.rule].name + ". "), h("p", { class: "tip" }, R[m.rule].tip),
              h("button", { class: "btn primary", onclick: () => { i++; show(); } }, i + 1 < marks.length ? "Дальше" : "Готово"));
          }
        }, R[k].name))),
        fb);
    }
    show();
    return box;
  }

  /* ---------- виды работы ---------- */
  const ids = (p) => Object.keys(D.texts).filter((k) => k[0] === p);
  const itemsOf = {
    slovar: () => D.vocab.map((v) => ({ id: v.id, title: v.title, meta: v.words.length + " слов" })),
    zritelnyj: () => ids("z").map((id) => ({ id, title: D.texts[id].title, meta: countWords(strip(D.texts[id].raw)) + " слов" })),
    preduprezhdayushchij: () => ids("p").map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    vyborochnyj: () => D.select.map((s) => ({ id: s.id, title: s.title, meta: "найди слова" })),
    raspredelitelnyj: () => D.sort.map((s) => ({ id: s.id, title: s.title, meta: s.items.length + " слов" })),
    kommentirovannyj: () => ids("c").map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    obyasnitelnyj: () => ids("e").map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    tvorcheskij: () => D.creative.map((c) => ({ id: c.id, title: c.title, meta: c.type === "free" ? "сочинение-продолжение" : c.items.length + " предложений" })),
    kontrolnyj: () => ids("k").map((id, n) => ({ id, title: D.texts[id].title, meta: (n + 1) + " четверть · " + countWords(strip(D.texts[id].raw)) + " слов" })),
    vpr: () => ids("w").map((id, n) => ({ id, title: D.texts[id].title, meta: "вариант " + (n + 1) + " · " + (countWords(strip(D.texts[id].raw)) + countWords(D.texts[id].title)) + " слов" }))
  };
  const finish = (type, id, grade) => store.set(type + ":" + id, starsOf(grade));
  const again = () => h("button", { class: "btn ghost", onclick: () => route() }, "Начать заново");
  const taskBox = (task, note) => h("div", { class: "box task" }, h("p", null, h("b", null, "Задание. "), task), note ? h("p", { class: "note" }, note) : null);

  /* проверка текстового диктанта: на экране — автоматически, в тетради — по образцу */
  function checkText(slot, type, id, t, typed, extra) {
    slot.innerHTML = "";
    if (typed != null) {
      const res = evaluate(strip(t.raw), typed);
      finish(type, id, res.grade);
      slot.append(h("div", { class: "results" }, resultBlock(res, "Результат"), explainList(t.raw), extra ? extra() : null));
    } else {
      slot.append(selfCheck(t, (g, o, p, out) => { finish(type, id, g); if (extra) out.append(extra()); }));
    }
    slot.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* 1. Словарный */
  function runVocab(root, id, type) {
    const v = D.vocab.find((x) => x.id === id);
    const words = v.words.map((w) => ({ show: w, plain: w.replace(/[[\]]/g, "") }));
    const hl = (w) => h("span", { html: w.show.replace(/\[([^\]]+)\]/g, "<mark>$1</mark>") });
    const stage = h("div", { class: "stage" });
    root.append(paperHead("Словарный диктант.", null, "Слова записывай в строчку через запятую, первое слово с заглавной буквы."), stage);
    if (isPaper()) {
      const slot = h("div");
      stage.append(wordDictation(words.map((w) => w.plain), () => {
        const wrong = new Set();
        const out = h("div");
        slot.append(h("div", { class: "results" }, h("h3", null, "Проверь по образцу"),
          h("p", { class: "note" }, "Нажми на слова, в которых у тебя ошибка. Трудная буква выделена."),
          h("div", { class: "pool flat" }, words.map((w, k) => h("button", { class: "chip big", "aria-pressed": "false", onclick: (e) => {
            const b = e.currentTarget; wrong.has(k) ? wrong.delete(k) : wrong.add(k);
            b.classList.toggle("bad", wrong.has(k)); b.setAttribute("aria-pressed", String(wrong.has(k)));
          } }, hl(w)))),
          h("p", null, h("button", { class: "btn primary", onclick: () => {
            const g = byErr(wrong.size, 1, 2);
            finish(type, id, g);
            out.innerHTML = "";
            out.append(gradeCard(g, ["Ошибок: " + wrong.size + " из " + words.length], null),
              wrong.size ? h("p", { class: "note" }, "Слова с ошибками выпиши три раза, поставь ударение и подчеркни трудную букву.") : null, h("p", null, again()));
          } }, "Узнать отметку")), out));
        slot.scrollIntoView({ behavior: "smooth", block: "start" });
      }), slot);
      return;
    }
    const myRun = runId;
    let i = 0;
    const answers = [];
    function ask() {
      stage.innerHTML = "";
      if (i >= words.length) return done();
      const w = words[i];
      const inp = h("input", { type: "text", class: "word-input", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "Запиши слово" });
      const fb = h("p", { class: "note", role: "status" });
      const speak = async () => { if (myRun !== runId) return; const ok = await Voice.say(w.plain, true); if (!ok) fb.textContent = "Звука нет. Слово: " + w.show.replace(/\[[^\]]+\]/g, "…"); };
      const next = h("button", { class: "btn primary", onclick: () => { answers.push(inp.value.trim()); i++; ask(); } }, i + 1 < words.length ? "Дальше" : "Завершить");
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") next.click(); });
      stage.append(h("div", { class: "stagecard" }, h("div", { class: "ph-top" }, h("div", { class: "ph-label" }, "Слушай и пиши"), h("div", { class: "ph-count" }, "Слово " + (i + 1) + " из " + words.length)),
        h("div", { class: "bar" }, h("i", { style: "width:" + Math.round(((i + 1) / words.length) * 100) + "%" }))),
        inp, fb, h("div", { class: "pl-btns" }, h("button", { class: "btn", onclick: speak }, icon("sound"), " Послушать ещё раз"), next));
      speak();
      inp.focus();
    }
    function done() {
      let err = 0;
      const rows = words.map((w, k) => {
        const ok = key(answers[k] || "").toLowerCase() === key(w.plain);
        if (!ok) err++;
        return h("tr", { class: ok ? "r-ok" : "r-bad" }, h("td", null, String(k + 1)), h("td", null, answers[k] || "—"), h("td", null, hl(w)));
      });
      const grade = byErr(err, 1, 2);
      finish(type, id, grade);
      stage.innerHTML = "";
      stage.append(gradeCard(grade, ["Ошибок: " + err + " из " + words.length + ". Буква, которую надо запомнить, выделена."]),
        h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "№"), h("th", null, "Твоя запись"), h("th", null, "Верно"))), h("tbody", null, rows)),
        h("p", null, h("button", { class: "btn primary", onclick: () => { i = 0; answers.length = 0; ask(); } }, "Пройти ещё раз")));
    }
    stage.append(h("div", { class: "box" }, h("p", null, "Слово прозвучит один раз. Запиши его так, как нужно писать. Повторить можно кнопкой."),
      h("button", { class: "btn primary", onclick: () => ask() }, "Начать")));
  }

  /* 9. Контрольный */
  function gramTasks(t) {
    return h("div", { class: "box" }, h("h3", null, "Грамматические задания"),
      isPaper() ? h("p", { class: "note" }, "Выполни задания в тетради после текста диктанта, затем открой ответ.") : null,
      h("ol", { class: "tasks" }, t.tasks.map((x) => h("li", null, h("p", null, x.q), h("details", null, h("summary", null, "Показать ответ"), h("p", { class: "ans" }, x.a))))));
  }
  function runControl(root, id, type) {
    const t = D.texts[id];
    const slot = h("div");
    root.append(paperHead("Диктант.", t.title),
      h("div", { class: "box" }, h("p", null, h("b", null, "Объём: "), countWords(strip(t.raw)) + " слов. ", h("b", null, "Четверть: "), t.q + "."),
        h("p", { class: "note" }, "Порядок: весь текст для знакомства, затем каждое предложение целиком, по частям и ещё раз целиком, в конце чтение для самопроверки. После диктанта — грамматические задания.")),
      player(t, { onDone: (txt) => checkText(slot, type, id, t, txt, () => gramTasks(t)) }), slot);
  }

  /* 3. Предупредительный */
  function runPrep(root, id, type) {
    const t = D.texts[id];
    const tipBox = h("div", { class: "tipbox", role: "status" }, "Нажимай на выделенные слова: появится объяснение.");
    const textEl = h("p", { class: "bigtext" });
    t.raw.split(/(\{[^|}]+\|[^}]+\})/).forEach((p) => {
      const m = p.match(/^\{([^|}]+)\|([^}]+)\}$/);
      if (m) textEl.append(h("button", { class: "mk", onclick: () => { tipBox.innerHTML = ""; tipBox.append(h("b", null, m[1] + ": "), R[m[2]].name + ". ", h("span", { class: "tip" }, R[m[2]].tip)); } }, m[1]));
      else textEl.append(p);
    });
    const dictSlot = h("div"), slot = h("div");
    const prep = h("div", { class: "box" }, h("h3", null, "Тема: " + t.topic), h("p", null, "Сначала разбери текст. Выделенные слова — орфограммы."), textEl, tipBox,
      h("p", null, h("button", { class: "btn primary", onclick: () => {
        prep.remove();
        dictSlot.append(paperHead("Диктант.", t.title), h("div", { class: "box" }, h("p", null, "Теперь текст скрыт. Слушай диктовку и записывай. Помни о разобранных орфограммах.")),
          player(t, { onDone: (txt) => checkText(slot, type, id, t, txt) }), slot);
      } }, "Орфограммы разобраны — начать диктовку")));
    root.append(prep, dictSlot);
  }

  /* 2. Зрительный */
  function runVisual(root, id, type) {
    const t = D.texts[id];
    const secs = Math.max(30, Math.round(countWords(strip(t.raw)) * 1.3));
    const stage = h("div", { class: "box" }), slot = h("div");
    const start = h("button", { class: "btn primary", onclick: () => {
      const myRun = runId;
      stage.innerHTML = "";
      const timer = h("p", { class: "timer", role: "timer" }, secs + " с");
      stage.append(timer, h("p", { class: "bigtext" }, strip(t.raw)), h("p", { class: "note" }, "Читай, находи орфограммы, запоминай слова и знаки препинания."));
      let left = secs;
      const iv = setInterval(() => {
        if (myRun !== runId) return clearInterval(iv);
        left--; timer.textContent = left + " с";
        if (left <= 0) { clearInterval(iv); hide(); }
      }, 1000);
      stage.append(h("p", null, h("button", { class: "btn ghost", onclick: () => { clearInterval(iv); hide(); } }, "Текст запомнили — скрыть")));
      function hide() {
        stage.innerHTML = "";
        if (isPaper()) {
          stage.append(h("p", null, "Текст скрыт. Запиши его по памяти в тетрадь."), h("p", null, h("button", { class: "btn primary", onclick: () => checkText(slot, type, id, t, null) }, "Открыть образец и проверить")));
          return;
        }
        const ta = h("textarea", { class: "lined", rows: 9, spellcheck: "false", autocomplete: "off", "aria-label": "Запись по памяти" });
        stage.append(h("p", null, "Текст скрыт. Запиши его по памяти."), ta, h("p", null, h("button", { class: "btn primary", onclick: () => { if (ta.value.trim()) checkText(slot, type, id, t, ta.value); } }, "Проверить")));
        ta.focus();
      }
    } }, "Показать текст (" + secs + " секунд)");
    stage.append(h("p", null, "Текст появится на " + secs + " секунд. Затем он исчезнет, и его нужно будет написать по памяти."), start);
    root.append(paperHead("Зрительный диктант.", t.title), stage, slot);
  }

  /* 4. Выборочный */
  function runSelect(root, id, type) {
    const s = D.select.find((x) => x.id === id);
    const targets = marksOf(s.raw).map((m) => m.word.toLowerCase());
    if (isPaper()) {
      const slot = h("div");
      root.append(paperHead("Выборочный диктант.", null, "Записывай только нужные слова, в строчку через запятую."), taskBox(s.task, "Текст читается по предложениям. Весь текст не записывай: выбирай на слух только слова с этой орфограммой."),
        player({ raw: s.raw }, { plain: true, doneLabel: "Открыть ответы и проверить", onDone: () => {
          const st = stepper("Слова пропущены или записаны неверно", targets.length);
          const out = h("div");
          slot.innerHTML = "";
          slot.append(h("div", { class: "results" }, h("h3", null, "Проверь по образцу"), h("p", null, "Нужно было выписать слов: " + targets.length + "."),
            h("div", { class: "paper" }, h("p", { class: "pp" }, targets.join(", ") + ".")), h("div", { class: "box" }, h("b", null, "Объяснение. "), s.why),
            h("div", { class: "counters" }, st), h("p", null, h("button", { class: "btn primary", onclick: () => { const g = byErr(st.value(), 1, 2); finish(type, id, g); out.innerHTML = ""; out.append(gradeCard(g, ["Ошибок: " + st.value()])); } }, "Узнать отметку")), out));
          slot.scrollIntoView({ behavior: "smooth", block: "start" });
        } }), slot);
      return;
    }
    const btns = [];
    const textEl = h("p", { class: "bigtext sel" });
    const mkBtn = (w, target) => {
      const b = h("button", { class: "tok", "aria-pressed": "false", onclick: () => { b.classList.toggle("on"); b.setAttribute("aria-pressed", String(b.classList.contains("on"))); } }, w);
      b.dataset.target = target ? "1" : "";
      btns.push(b);
      return b;
    };
    s.raw.split(/(\{[^|}]+\|[^}]+\})/).forEach((seg) => {
      const m = seg.match(/^\{([^|}]+)\|[^}]+\}$/);
      if (m) textEl.append(mkBtn(m[1], true));
      else seg.split(/([\p{L}][\p{L}-]*)/u).forEach((p, i) => textEl.append(i % 2 ? mkBtn(p, false) : p));
    });
    const slot = h("div");
    const check = h("button", { class: "btn primary", onclick: () => {
      let found = 0, missed = 0, wrong = 0, total = 0;
      btns.forEach((b) => {
        const on = b.classList.contains("on"), tg = !!b.dataset.target;
        b.disabled = true;
        if (tg) total++;
        if (tg && on) { found++; b.classList.add("good"); }
        else if (tg && !on) { missed++; b.classList.add("miss"); }
        else if (!tg && on) { wrong++; b.classList.add("bad"); }
      });
      const grade = byErr(missed + wrong, 1, 2);
      finish(type, id, grade);
      check.disabled = true;
      slot.innerHTML = "";
      slot.append(gradeCard(grade, ["Найдено: " + found + " из " + total, "Пропущено: " + missed, "Лишних: " + wrong]),
        h("p", { class: "legend" }, h("span", { class: "good-t" }, "зелёным"), " — найдено верно, ", h("span", { class: "miss-t" }, "оранжевым с рамкой"), " — пропущено, ", h("span", { class: "bad-t" }, "красным"), " — выбрано лишнее."),
        h("div", { class: "box" }, h("b", null, "Объяснение. "), s.why));
    } }, "Проверить");
    root.append(taskBox(s.task, "Нажимай на слова, чтобы выбрать или снять выбор."), textEl, h("p", { class: "pl-btns" }, check, again()), slot);
  }

  /* 5. Распределительный */
  function runSort(root, id, type) {
    const s = D.sort.find((x) => x.id === id);
    const items = shuffle(s.items.map((it, n) => ({ w: it[0], c: it[1], n })));
    if (isPaper()) {
      const slot = h("div");
      root.append(paperHead("Распределительный диктант.", null, "Начерти таблицу: столбиков — " + s.cols.length + ". Подпиши их: " + s.cols.join("; ") + "."), taskBox(s.task, "Слова диктуются вразнобой. Каждое слово записывай в свой столбик."),
        wordDictation(items.map((x) => x.w), () => {
          const st = stepper("Слова не в том столбике или с ошибкой", items.length);
          const out = h("div");
          slot.append(h("div", { class: "results" }, h("h3", null, "Проверь по образцу"),
            h("div", { class: "cols c" + s.cols.length }, s.cols.map((name, ci) => h("div", { class: "col key" }, h("h3", null, name), h("div", { class: "cl" }, s.items.filter((x) => x[1] === ci).map((x) => h("span", { class: "chip good" }, x[0])))))),
            h("div", { class: "box" }, h("b", null, "Правило. "), s.why), h("div", { class: "counters" }, st),
            h("p", null, h("button", { class: "btn primary", onclick: () => { const g = byErr(st.value(), 1, 3); finish(type, id, g); out.innerHTML = ""; out.append(gradeCard(g, ["Ошибок: " + st.value() + " из " + items.length])); } }, "Узнать отметку")), out));
          slot.scrollIntoView({ behavior: "smooth", block: "start" });
        }), slot);
      return;
    }
    const place = {};
    let sel = null;
    const pool = h("div", { class: "pool", "aria-label": "Слова" });
    const cols = s.cols.map((name, ci) => h("div", { class: "col", tabindex: "0", role: "button", "aria-label": "Столбик: " + name, onclick: () => drop(ci), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); drop(ci); } } }, h("h3", null, name), h("div", { class: "cl" })));
    const chips = {};
    items.forEach((it) => { chips[it.n] = h("button", { class: "chip", onclick: (e) => { e.stopPropagation(); pick(it.n); } }, it.w); pool.append(chips[it.n]); });
    function pick(n) {
      if (root.dataset.locked) return;
      if (place[n] != null) { delete place[n]; pool.append(chips[n]); chips[n].classList.remove("sel"); sel = null; return; }
      if (sel != null) chips[sel].classList.remove("sel");
      sel = sel === n ? null : n;
      if (sel != null) chips[sel].classList.add("sel");
    }
    function drop(ci) {
      if (root.dataset.locked || sel == null) return;
      place[sel] = ci;
      chips[sel].classList.remove("sel");
      cols[ci].querySelector(".cl").append(chips[sel]);
      sel = null;
    }
    const slot = h("div");
    const check = h("button", { class: "btn primary", onclick: () => {
      slot.innerHTML = "";
      if (Object.keys(place).length < items.length) { slot.append(h("p", { class: "note warn" }, "Сначала распредели все слова: выбери слово, затем нажми на нужный столбик.")); return; }
      let err = 0;
      items.forEach((it) => { const ok = place[it.n] === it.c; chips[it.n].classList.add(ok ? "good" : "bad"); if (!ok) { err++; chips[it.n].textContent = it.w + " → " + s.cols[it.c]; } });
      root.dataset.locked = "1"; check.disabled = true;
      const grade = byErr(err, 1, 3);
      finish(type, id, grade);
      slot.append(gradeCard(grade, ["Ошибок: " + err + " из " + items.length + ". У неверных слов указан правильный столбик."]), h("div", { class: "box" }, h("b", null, "Правило. "), s.why));
    } }, "Проверить");
    root.append(taskBox(s.task, "Нажми на слово, затем на нужный столбик. Чтобы вернуть слово, нажми на него ещё раз."),
      pool, h("div", { class: "cols c" + cols.length }, cols), h("p", { class: "pl-btns" }, check, again()), slot);
  }

  /* 6. Комментированный: послушай — объясни орфограммы — запиши */
  function runComment(root, id, type) {
    const t = D.texts[id];
    const rawS = sentences(t.raw);
    let i = 0, o = 0, p = 0, qr = 0, qt = 0;
    const myRun = runId;
    const stage = h("div"), slot = h("div");
    root.append(paperHead("Диктант.", t.title), h("div", { class: "box" }, h("p", null, "Работаем по предложениям: послушай, объясни орфограммы вслух и выбери правило, затем запиши предложение.")), stage, slot);
    function step() {
      stage.innerHTML = "";
      if (i >= rawS.length) return summary();
      const plain = strip(rawS[i]);
      const marks = marksOf(rawS[i]).map((m) => ({ ...m, sentence: plain }));
      const fb = h("p", { class: "note", role: "status" });
      const hear = async () => { if (myRun !== runId) return; const ok = await Voice.say(plain); if (!ok) fb.textContent = plain; };
      const writeSlot = h("div");
      const nextBtn = () => h("button", { class: "btn primary", onclick: () => { i++; step(); } }, i + 1 < rawS.length ? "Следующее предложение" : "Показать итог");
      const toWrite = () => {
        if (isPaper()) { writeSlot.append(h("div", { class: "box" }, h("p", null, "Запиши предложение в тетрадь. Подчеркни орфограммы, которые объяснял."), h("p", { class: "pl-btns" }, h("button", { class: "btn", onclick: hear }, icon("sound"), " Послушать ещё раз"), nextBtn()))); return; }
        const ta = h("textarea", { class: "lined", rows: 2, spellcheck: "false", autocomplete: "off", "aria-label": "Запись предложения" });
        const out = h("div");
        const chk = h("button", { class: "btn primary", onclick: () => {
          if (!ta.value.trim()) return;
          chk.disabled = true; ta.disabled = true;
          const res = evaluate(plain, ta.value);
          o += res.o; p += res.p;
          out.append(resultBlock(res, "Проверка предложения"), h("p", null, nextBtn()));
        } }, "Проверить предложение");
        writeSlot.append(h("p", null, "Теперь запиши предложение по памяти."), ta, h("p", { class: "pl-btns" }, h("button", { class: "btn", onclick: hear }, icon("sound"), " Послушать ещё раз"), chk), out);
        ta.focus();
      };
      stage.append(h("div", { class: "stagecard" }, h("div", { class: "ph-top" }, h("div", { class: "ph-label" }, "Слушаем и объясняем"), h("div", { class: "ph-count" }, "Предложение " + (i + 1) + " из " + rawS.length)),
        h("div", { class: "bar" }, h("i", { style: "width:" + Math.round(((i + 1) / rawS.length) * 100) + "%" }))),
        h("p", { class: "pl-btns" }, h("button", { class: "btn", onclick: hear }, icon("sound"), " Послушать предложение")), fb,
        marks.length ? commentQuiz(marks, (r, tot) => { qr += r; qt += tot; toWrite(); }, false) : null, writeSlot);
      if (!marks.length) toWrite();
      hear();
    }
    function summary() {
      stage.append(h("div", { class: "box" }, h("p", null, "Орфограммы объяснены верно: ", h("b", null, qr + " из " + qt), ".")));
      if (isPaper()) { checkText(slot, type, id, t, null); return; }
      const grade = gradeOf(o, p);
      finish(type, id, grade);
      stage.append(gradeCard(grade, ["Орфографических ошибок: " + o, "Пунктуационных ошибок: " + p], "Итог"), h("p", null, again()));
    }
    step();
  }

  /* 7. Объяснительный */
  function runExplain(root, id, type) {
    const t = D.texts[id];
    const slot = h("div"), quizSlot = h("div");
    const quiz = () => {
      const marks = marksOf(t.raw).map((m) => ({ ...m, sentence: sentences(strip(t.raw)).find((s) => s.includes(m.word)) || "" }));
      return h("div", { class: "box" }, h("h3", null, "Теперь объясни орфограммы"), commentQuiz(marks, (r, tot) => quizSlot.append(h("div", { class: "box" }, h("p", null, "Орфограммы объяснены верно: ", h("b", null, r + " из " + tot), ".")))), quizSlot);
    };
    root.append(paperHead("Диктант.", t.title), h("div", { class: "box" }, h("p", null, h("b", null, "Тема: "), t.topic + ". Сначала запиши текст под диктовку, затем объясни орфограммы.")),
      player(t, { onDone: (txt) => { checkText(slot, type, id, t, txt, isPaper() ? quiz : null); if (!isPaper()) slot.append(quiz()); } }), slot);
  }

  /* 8. Творческий */
  function runCreative(root, id, type) {
    const c = D.creative.find((x) => x.id === id);
    if (c.type === "transform") {
      const inputs = [];
      const slot = h("div");
      const list = h("ol", { class: "tasks" }, c.items.map((it, n) => {
        const inp = isPaper() ? null : h("input", { type: "text", class: "wide", autocomplete: "off", spellcheck: "false", "aria-label": "Ответ " + (n + 1) });
        inputs.push(inp);
        return h("li", null, h("p", { class: "snt" }, it.src, " ", Voice.has(it.src) ? h("button", { class: "btn ghost sm", "aria-label": "Послушать предложение", onclick: () => Voice.say(it.src) }, icon("sound")) : null), inp, h("p", { class: "ans", hidden: true }));
      }));
      const reveal = (good) => c.items.forEach((it, n) => {
        const lbl = list.children[n].querySelector(".ans");
        lbl.hidden = false;
        lbl.className = "ans " + (good && good[n] ? "ok" : good ? "no" : "ok");
        lbl.textContent = good && good[n] ? "Верно" : "Образец: " + it.ans[0];
      });
      const st = stepper("Предложения с ошибкой", c.items.length);
      const check = h("button", { class: "btn primary", onclick: () => {
        slot.innerHTML = "";
        if (isPaper()) {
          reveal(null);
          check.remove();
          slot.append(h("div", { class: "counters" }, st), h("p", null, h("button", { class: "btn primary", onclick: (e) => { const g = byErr(st.value(), 1, 2); finish(type, id, g); e.currentTarget.parentNode.after(gradeCard(g, ["Ошибок: " + st.value() + " из " + c.items.length]), h("div", { class: "box" }, c.why)); e.currentTarget.disabled = true; } }, "Узнать отметку")));
          return;
        }
        const good = c.items.map((it, n) => it.ans.some((a) => normAns(a) === normAns(inputs[n].value)));
        reveal(good);
        const err = good.filter((x) => !x).length;
        const grade = byErr(err, 1, 2);
        finish(type, id, grade);
        check.disabled = true;
        slot.append(gradeCard(grade, ["Верно: " + (c.items.length - err) + " из " + c.items.length]), h("div", { class: "box" }, c.why));
      } }, isPaper() ? "Показать образцы и проверить" : "Проверить");
      root.append(paperHead("Творческий диктант.", null), taskBox(c.task, isPaper() ? "Запиши изменённые предложения в тетрадь, затем сверь с образцом." : "Знаки препинания и заглавные буквы тоже важны. Буквы е и ё приложение считает одинаковыми."), list, h("p", null, check), slot);
      return;
    }
    const ta = isPaper() ? null : h("textarea", { class: "lined", rows: 9, spellcheck: "false", "aria-label": "Продолжение рассказа" });
    const counter = h("p", { class: "note", role: "status" });
    if (ta) {
      ta.value = c.start;
      const upd = () => { const txt = ta.value.slice(c.start.length); counter.textContent = "Предложений: " + (txt.match(/[.!?…]+/g) || []).length + ". Слов в продолжении: " + countWords(txt) + "."; };
      ta.addEventListener("input", upd); upd();
    }
    const boxes = c.checks.map((x) => h("label", { class: "chk" }, h("input", { type: "checkbox" }), " " + x));
    const out = h("div");
    const fin = h("button", { class: "btn primary", onclick: () => {
      const n = boxes.filter((b) => b.querySelector("input").checked).length;
      const grade = n === c.checks.length ? 5 : n >= c.checks.length - 1 ? 4 : n >= 3 ? 3 : 2;
      finish(type, id, grade);
      out.innerHTML = "";
      out.append(gradeCard(grade, ["Выполнено критериев: " + n + " из " + c.checks.length, "Это самооценка. Покажи работу учителю: он оценит и текст, и орфографию."]));
    } }, "Оценить себя");
    root.append(paperHead("Творческая работа.", null), taskBox(c.task, isPaper() ? "Запиши рассказ в тетрадь." : null), ta, ta ? counter : null, h("div", { class: "box" }, h("h3", null, "Проверь себя по критериям"), boxes), h("p", null, fin), out);
  }

  /* ---------- 10. Диктант в формате ВПР ---------- */
  const POS = ["сущ.", "прил.", "глаг.", "мест.", "нареч.", "числ.", "предлог", "союз", "частица"];
  const k1Of = (o) => (o === 0 ? 4 : o <= 2 ? 3 : o <= 4 ? 2 : o === 5 ? 1 : 0);
  const k2Of = (p) => (p === 0 ? 3 : p === 1 ? 2 : p === 2 ? 1 : 0);
  const posScore = (e) => (e === 0 ? 3 : e === 1 ? 2 : e === 2 ? 1 : 0);
  const wordsOf = (s) => s.split(" ").map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""));
  function vprKey(t) {
    const ss = sentences(strip(t.raw)), v = t.vpr;
    const s3 = wordsOf(ss[v.t3.n - 1]);
    return h("div", { class: "box" }, h("h3", null, "Ключ к заданиям"),
      h("p", null, h("b", null, "Задание 2. "), "Подходит любое из предложений (однородные члены подчёркнуты):"),
      h("ul", { class: "plain" }, Object.keys(v.t2).map((k) => h("li", { class: "snt" }, ss[k].split(" ").map((w, i) => [v.t2[k].includes(i) ? h("u", { class: v.kind === "сказуемыми" ? "u2" : "u1" }, w) : w, " "])))),
      h("p", null, h("b", null, "Задание 3. "), "Главные члены и части речи:"),
      h("div", { class: "parse" }, s3.map((w, i) => h("span", { class: "pw" }, h("small", null, v.t3.pos[i]), h("span", { class: v.t3.subj.includes(i) ? "u1" : v.t3.pred.includes(i) ? "u2" : "" }, w)))),
      h("p", { class: "note" }, "Подлежащее подчёркивается одной чертой, сказуемое — двумя."));
  }
  function vprScore(parts, note) {
    const total = parts.reduce((a, x) => a + x[1], 0), max = parts.reduce((a, x) => a + x[2], 0);
    const st = total >= 13 ? 3 : total >= 10 ? 2 : total >= 7 ? 1 : 0;
    const el = h("div", { class: "result" }, h("h3", null, "Баллы за часть 1"),
      h("div", { class: "grade" }, h("span", { class: "gnum wide" }, total + " из " + max), h("div", null, stars(st))),
      h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "Критерий"), h("th", null, "Баллы"))),
        h("tbody", null, parts.map((x) => h("tr", null, h("td", null, x[0]), h("td", null, x[1] + " из " + x[2]))))),
      h("p", { class: "note" }, note || "Отметка за ВПР ставится по сумме баллов обеих частей (максимум 36), поэтому здесь показаны только баллы за часть 1."));
    el.stars = st;
    return el;
  }
  function runVpr(root, id, type) {
    const t = D.texts[id], v = t.vpr;
    const ss = sentences(strip(t.raw));
    const s3 = ss[v.t3.n - 1], w3 = wordsOf(s3);
    const slot = h("div");
    const hear3 = () => h("button", { class: "btn", onclick: () => Voice.say(s3) }, icon("sound"), " Послушать предложение для задания 3");
    const t2text = "Найди в тексте одно предложение с однородными " + v.kind + ". Выпиши это предложение и подчеркни в нём однородные " + (v.kind === "сказуемыми" ? "сказуемые" : "подлежащие") + ".";
    const t3text = "Выпиши из текста " + v.t3.n + "-е предложение. 1) Подчеркни в нём главные члены. 2) Над каждым словом напиши, какой частью речи оно является.";
    root.append(
      h("div", { class: "box" }, h("p", null, h("b", null, "Часть 1 проверочной работы: "), "диктант и два задания по написанному тексту. На работу отводится один урок, не более 45 минут."),
        h("p", { class: "note" }, "Пользоваться учебником, словарями и справочниками нельзя. Текст читается три раза: целиком, по предложениям для записи и ещё раз для самопроверки.")),
      isPaper() ? h("div", { class: "box nb" }, h("h3", null, "Подготовь лист"), h("div", { class: "paper sample" }, h("p", { class: "pc" }, t.title)), h("p", { class: "note" }, "В ВПР диктант пишут на бланке. На тренировке возьми двойной лист или тетрадь. Название запиши посередине строки.")) : h("div", { class: "box" }, h("p", null, h("b", null, "Название: "), t.title, ". Набирать его не нужно.")),
      player(t, { doneLabel: isPaper() ? "Диктант записан — к заданиям" : "Диктант записан — к заданиям", onDone: (txt, ta) => {
        if (ta) ta.readOnly = true;
        slot.innerHTML = "";
        isPaper() ? paperTasks() : screenTasks(txt);
        slot.scrollIntoView({ behavior: "smooth", block: "start" });
      } }), slot);

    function paperTasks() {
      const keySlot = h("div");
      slot.append(h("div", { class: "box task" }, h("h3", null, "Задания 2 и 3"), h("p", null, h("b", null, "2. "), t2text), h("p", null, h("b", null, "3. "), t3text),
        h("p", { class: "note" }, "По правилам ВПР после диктанта учитель читает вслух предложение для задания 3."), h("p", null, hear3())),
        h("p", null, h("button", { class: "btn primary", onclick: (e) => {
          e.currentTarget.disabled = true;
          const sc = selfCheck(t, () => {}, { noBtn: true });
          const s2 = h("select", { class: "tempo", "aria-label": "Баллы за задание 2" },
            [[3, "3 — предложение найдено, выписано без ошибок, однородные члены подчёркнуты верно"], [2, "2 — при выписывании одна орфографическая или пунктуационная ошибка"], [1, "1 — при выписывании две-три ошибки"], [0, "0 — предложение найдено неверно или однородные члены подчёркнуты неверно"]].map((x) => h("option", { value: x[0] }, x[1])));
          const s31 = h("select", { class: "tempo", "aria-label": "Баллы за задание 3, пункт 1" }, [[1, "1 — оба главных члена подчёркнуты верно"], [0, "0 — есть ошибка в подчёркивании"]].map((x) => h("option", { value: x[0] }, x[1])));
          const st3 = stepper("Ошибки в частях речи", w3.length);
          const out = h("div");
          keySlot.append(sc, vprKey(t), h("div", { class: "box" }, h("h3", null, "Оцени задания по критериям"),
            h("p", null, h("label", null, "Задание 2: ", s2)), h("p", null, h("label", null, "Задание 3, главные члены: ", s31)), h("div", { class: "counters" }, st3),
            h("p", null, h("button", { class: "btn primary", onclick: () => {
              const r = sc.read();
              const card = vprScore([["К1. Орфография (ошибок: " + r.o + ")", k1Of(r.o), 4], ["К2. Пунктуация (ошибок: " + r.p + ")", k2Of(r.p), 3], ["Задание 2. Однородные члены", +s2.value, 3], ["Задание 3 (1). Главные члены", +s31.value, 1], ["Задание 3 (2). Части речи", posScore(st3.value()), 3]]);
              store.set(type + ":" + id, card.stars);
              out.innerHTML = ""; out.append(card, workOnErrors(t.raw));
              out.scrollIntoView({ behavior: "smooth", block: "nearest" });
            } }, "Посчитать баллы")), out));
          keySlot.scrollIntoView({ behavior: "smooth", block: "start" });
        } }, "Задания выполнены — открыть ключ")), keySlot);
    }

    function screenTasks(txt) {
      let chosen = null;
      const picked = new Set();
      const wordsBox = h("div", { class: "bigtext sel" });
      const list = h("div", { class: "sentlist" }, ss.map((s, k) => h("button", { class: "sent", "aria-pressed": "false", onclick: (e) => {
        chosen = k; picked.clear();
        [...list.children].forEach((b) => { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); });
        e.currentTarget.classList.add("on"); e.currentTarget.setAttribute("aria-pressed", "true");
        wordsBox.innerHTML = "";
        wordsBox.append(h("p", { class: "note" }, "Теперь нажми на однородные " + (v.kind === "сказуемыми" ? "сказуемые" : "подлежащие") + "."),
          s.split(" ").map((w, i) => [h("button", { class: "tok", "aria-pressed": "false", onclick: (ev) => { picked.has(i) ? picked.delete(i) : picked.add(i); ev.currentTarget.classList.toggle("on", picked.has(i)); ev.currentTarget.setAttribute("aria-pressed", String(picked.has(i))); } }, w), " "]));
      } }, s)));
      const role = w3.map(() => 0), posSel = [];
      const parse = h("div", { class: "parse edit" }, w3.map((w, i) => {
        const sel = h("select", { "aria-label": "Часть речи слова " + w }, h("option", { value: "" }, "часть речи"), POS.map((p) => h("option", { value: p }, p)));
        posSel.push(sel);
        const b = h("button", { class: "pbtn", title: "Нажми: подлежащее, сказуемое или без подчёркивания", onclick: () => { role[i] = (role[i] + 1) % 3; b.className = "pbtn " + ["", "u1", "u2"][role[i]]; b.setAttribute("aria-label", w + ": " + ["не подчёркнуто", "подлежащее", "сказуемое"][role[i]]); } }, w);
        return h("span", { class: "pw" }, sel, b);
      }));
      const out = h("div");
      const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
      const fin = h("button", { class: "btn primary", onclick: () => {
        fin.disabled = true;
        const res = evaluate(strip(t.raw).replace(/\n/g, " "), txt);
        const ok2 = chosen != null && v.t2[chosen] && same([...picked], v.t2[chosen]);
        const ok31 = same(role.map((r, i) => (r === 1 ? i : -1)).filter((x) => x >= 0), v.t3.subj) && same(role.map((r, i) => (r === 2 ? i : -1)).filter((x) => x >= 0), v.t3.pred);
        const posErr = posSel.filter((s, i) => s.value !== v.t3.pos[i]).length;
        posSel.forEach((s, i) => s.classList.add(s.value === v.t3.pos[i] ? "good" : "bad"));
        const card = vprScore([["К1. Орфография (ошибок: " + res.o + ")", k1Of(res.o), 4], ["К2. Пунктуация (ошибок: " + res.p + ")", k2Of(res.p), 3], ["Задание 2. Однородные члены", ok2 ? 3 : 0, 3], ["Задание 3 (1). Главные члены", ok31 ? 1 : 0, 1], ["Задание 3 (2). Части речи (ошибок: " + posErr + ")", posScore(posErr), 3]]);
        store.set(type + ":" + id, card.stars);
        out.append(card, h("div", { class: "result" }, h("h3", null, "Проверка диктанта"), diffLegend(), renderDiff(res.ops)), vprKey(t), explainList(t.raw, false));
        out.scrollIntoView({ behavior: "smooth", block: "start" });
      } }, "Завершить работу и посчитать баллы");
      slot.append(h("div", { class: "box task" }, h("h3", null, "Задание 2"), h("p", null, "Найди в тексте одно предложение с однородными " + v.kind + ". Нажми на это предложение и отметь в нём однородные " + (v.kind === "сказуемыми" ? "сказуемые" : "подлежащие") + "."), list, wordsBox),
        h("div", { class: "box task" }, h("h3", null, "Задание 3"), h("p", null, "Работаем с " + v.t3.n + "-м предложением. 1) Нажимай на слово, чтобы подчеркнуть: одно нажатие — подлежащее, два — сказуемое. 2) Над каждым словом выбери часть речи."), h("p", null, hear3()), parse),
        h("p", null, fin), out);
    }
  }

  /* ---------- страницы ---------- */
  function gradeTable() {
    return h("table", { class: "norms" },
      h("thead", null, h("tr", null, h("th", null, "Отметка"), h("th", null, "Контрольный диктант"), h("th", null, "Словарный диктант"))),
      h("tbody", null,
        h("tr", null, h("td", null, "«5»"), h("td", null, "нет ошибок"), h("td", null, "нет ошибок")),
        h("tr", null, h("td", null, "«4»"), h("td", null, "до 3 ошибок: не больше 2 орфографических и 2 пунктуационных"), h("td", null, "1 ошибка")),
        h("tr", null, h("td", null, "«3»"), h("td", null, "4–5 ошибок"), h("td", null, "2 ошибки")),
        h("tr", null, h("td", null, "«2»"), h("td", null, "6 и более ошибок"), h("td", null, "3 и более ошибок"))));
  }
  function vprTable() {
    return h("table", { class: "norms" },
      h("thead", null, h("tr", null, h("th", null, "Критерий ВПР"), h("th", null, "Баллы"))),
      h("tbody", null,
        h("tr", null, h("td", null, "К1. Орфография: нет ошибок — 4; не более двух — 3; три-четыре — 2; пять — 1; больше пяти — 0"), h("td", null, "0–4")),
        h("tr", null, h("td", null, "К2. Пунктуация: нет ошибок — 3; одна — 2; две — 1; больше двух — 0"), h("td", null, "0–3")),
        h("tr", null, h("td", null, "Задание 2. Однородные члены предложения"), h("td", null, "0–3")),
        h("tr", null, h("td", null, "Задание 3 (1). Главные члены предложения"), h("td", null, "0–1")),
        h("tr", null, h("td", null, "Задание 3 (2). Части речи: без ошибок — 3; одна — 2; две — 1"), h("td", null, "0–3"))));
  }
  function modeSwitch() {
    const mk = (m, ic, title, sub) => h("button", { class: "mode" + (mode === m ? " on" : ""), "aria-pressed": String(mode === m), onclick: () => { mode = m; ls.set("mode", m); route(true); } },
      icon(ic), h("span", null, h("b", null, title), h("small", null, sub)));
    return h("div", { class: "modes", role: "group", "aria-label": "Где пишем работу" },
      mk("paper", "paper", "Пишу в тетради", "Диктует голос, проверяем по образцу"),
      mk("screen", "screen", "Печатаю на экране", "Ошибки находит приложение"));
  }
  function progressOf(typeId, best) {
    const its = itemsOf[typeId]();
    return { done: its.filter((it) => best[typeId + ":" + it.id] != null).length, total: its.length, stars: its.reduce((a, it) => a + (best[typeId + ":" + it.id] || 0), 0) };
  }
  function home() {
    const best = store.get();
    let done = 0, total = 0, st = 0;
    const grid = h("div", { class: "grid" }, D.types.map((t) => {
      const p = progressOf(t.id, best);
      done += p.done; total += p.total; st += p.stars;
      return h("a", { class: "tile", href: "#/t/" + t.id },
        h("span", { class: "tbadge" }, icon(t.id)),
        h("span", { class: "tname" }, t.num + ". " + t.name),
        h("span", { class: "tsub" }, t.sub),
        h("span", { class: "tfoot" }, h("span", { class: "tmin" }, t.min), h("span", { class: "tdone" }, p.done + " из " + p.total)));
    }));
    return h("div", null,
      h("section", { class: "hero" },
        h("p", { class: "eyebrow" }, "Русский язык · 4 класс"),
        h("h1", null, "Диктанты"),
        h("p", { class: "lead" }, "Десять видов диктантов, включая тренировку в формате ВПР. Текст диктует записанный голос: целиком, по смысловым отрезкам и ещё раз для проверки."),
        modeSwitch(),
        h("div", { class: "myprog" }, icon("star", "on"), h("span", null, "Мои успехи: выполнено ", h("b", null, done + " из " + total), ", звёзд: ", h("b", null, String(st))))),
      h("section", { id: "types" }, h("h2", null, "Выбери вид диктанта"), grid),
      h("details", { class: "box teach" }, h("summary", null, "Учителю: нормы оценки и листы для печати"),
        h("p", null, h("a", { class: "btn", href: "#/teacher" }, "Открыть режим учителя")),
        h("h3", null, "Отметки за диктант"), gradeTable(),
        h("p", { class: "note" }, "Нормы ориентировочные и соответствуют типовым критериям для начальной школы. Если в школе утверждены другие, используйте их."),
        h("h3", null, "Баллы за часть 1 ВПР"), vprTable(),
        h("p", { class: "note" }, "Критерии взяты из образца ВПР по русскому языку для 4 класса. Негрубые и однотипные ошибки, а также исправления приложение не различает: их учитывает учитель. Все тексты подборки авторские.")));
  }
  function crumbs(list) {
    return h("div", { class: "crumbs", role: "navigation", "aria-label": "Навигация по диктантам" }, list.map((c, i) => [i ? " / " : "", c[0] ? h("a", { href: c[0] }, c[1]) : h("span", null, c[1])]));
  }
  const modeChip = () => h("span", { class: "modechip" }, icon(isPaper() ? "paper" : "screen"), isPaper() ? "Пишу в тетради" : "Печатаю на экране", " · ", h("a", { href: "#/" }, "изменить"));
  function notFound() { return h("div", null, h("h1", null, "Страница не найдена"), h("p", null, h("a", { href: "#/" }, "Вернуться к списку диктантов"))); }
  function typePage(id) {
    const t = D.types.find((x) => x.id === id);
    if (!t) return notFound();
    const best = store.get();
    return h("div", null,
      crumbs([["#/", "Диктанты"], [null, t.name]]),
      h("div", { class: "thead" }, h("span", { class: "tbadge big" }, icon(t.id)), h("div", null, h("h1", null, t.name), h("p", { class: "lead" }, t.desc))),
      modeChip(),
      h("section", null, h("h2", null, "Выбери диктант"),
        h("div", { class: "list" }, itemsOf[id]().map((it) => h("a", { class: "item", href: "#/r/" + id + "/" + it.id },
          h("span", { class: "ititle" }, it.title), h("span", { class: "imeta" }, it.meta),
          best[id + ":" + it.id] != null ? h("span", { class: "ibest" }, stars(best[id + ":" + it.id])) : h("span", { class: "ibest new" }, "ещё не выполнен"))))),
      h("details", { class: "box" }, h("summary", null, "Как проводится этот диктант"),
        h("ol", { class: "steps" }, t.how.map((s) => h("li", null, s))), h("p", { class: "note" }, "Примерное время: " + t.min)));
  }
  const RUN = { slovar: runVocab, zritelnyj: runVisual, preduprezhdayushchij: runPrep, vyborochnyj: runSelect, raspredelitelnyj: runSort, kommentirovannyj: runComment, obyasnitelnyj: runExplain, tvorcheskij: runCreative, kontrolnyj: runControl, vpr: runVpr };
  function runPage(type, id) {
    const t = D.types.find((x) => x.id === type);
    const info = t && itemsOf[type]().find((x) => x.id === id);
    if (!info) return notFound();
    const body = h("div", { id: "run" });
    const wrap = h("div", null, crumbs([["#/", "Диктанты"], ["#/t/" + type, t.name], [null, info.title]]),
      h("h1", null, info.title), h("p", { class: "lead" }, t.name + ". " + t.sub + "."), modeChip(), body);
    RUN[type](body, id, type);
    wrap.append(h("p", { class: "after" }, h("a", { class: "btn ghost", href: "#/t/" + type }, "К списку"), " ",
      (D.texts[id] || D.vocab.find((v) => v.id === id)) ? h("a", { class: "btn ghost", href: "#/teacher/" + id }, "Лист учителя") : null));
    return wrap;
  }

  /* ---------- режим учителя ---------- */
  function orderList() {
    return h("ol", { class: "steps" },
      h("li", null, "Сообщите цель работы и прочитайте весь текст медленно и выразительно. Чтение не должно быть «подсказывающим»."),
      h("li", null, "Читайте предложение целиком, дети слушают. Запись начинается только после того, как предложение дочитано до конца. Затем диктуйте его по смысловым отрезкам."),
      h("li", null, "Слова с неизученными орфограммами заранее запишите на доске и проговаривайте при диктовке."),
      h("li", null, "После записи прочитайте весь текст ещё раз с паузами после каждого предложения для самопроверки."),
      h("li", null, "Грамматические задания запишите на доске до урока. В формате ВПР после диктанта прочитайте вслух предложение для задания 3."));
  }
  function teacherHome() {
    const groups = D.types.map((t) => {
      const its = itemsOf[t.id]().filter((it) => D.texts[it.id] || D.vocab.find((v) => v.id === it.id));
      if (!its.length) return null;
      return h("section", null, h("h2", null, t.num + ". " + t.name), h("ul", { class: "plain" }, its.map((it) => h("li", null, h("a", { href: "#/teacher/" + it.id }, it.title), " — " + it.meta))));
    });
    return h("div", null, crumbs([["#/", "Диктанты"], [null, "Режим учителя"]]), h("h1", null, "Режим учителя"),
      h("p", { class: "lead" }, "Тексты с ключами, орфограммами и нормами оценки. Каждый лист можно распечатать или озвучить по предложениям."),
      h("section", { class: "box" }, h("h2", null, "Порядок диктовки"), orderList()), groups);
  }
  function teacherPage(id) {
    const v = D.vocab.find((x) => x.id === id);
    const t = D.texts[id];
    if (!v && !t) return notFound();
    const title = v ? v.title : t.title;
    const wrap = h("div", { class: "print-area" }, crumbs([["#/", "Диктанты"], ["#/teacher", "Режим учителя"], [null, title]]), h("h1", null, title),
      h("p", { class: "noprint pl-btns" }, h("button", { class: "btn primary", onclick: printSheet }, "Распечатать лист учителя"), h("button", { class: "btn ghost", onclick: () => Voice.stop() }, "Остановить звук")));
    const sayBtn = (text, slow) => h("button", { class: "btn ghost sm noprint", "aria-label": "Озвучить", onclick: () => { Voice.stop(); Voice.say(text, slow); } }, icon("sound"));
    if (v) {
      const plain = v.words.map((w) => w.replace(/[[\]]/g, ""));
      wrap.append(h("p", { class: "lead" }, "Словарный диктант: " + v.words.length + " слов. Читайте слово чётко один раз, повтор — по просьбе."),
        h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "№"), h("th", null, "Слово (орфограмма выделена)"), h("th", { class: "noprint" }, ""))),
          h("tbody", null, v.words.map((w, k) => h("tr", null, h("td", null, String(k + 1)), h("td", { html: w.replace(/\[([^\]]+)\]/g, "<mark>$1</mark>") }), h("td", { class: "noprint" }, sayBtn(plain[k], true)))))),
        h("p", { class: "note" }, "Нормы: «5» — нет ошибок, «4» — 1 ошибка, «3» — 2 ошибки, «2» — 3 и более."));
      return wrap;
    }
    const sents = sentences(strip(t.raw));
    const nw = countWords(strip(t.raw)) + (t.vpr ? countWords(t.title) : 0);
    wrap.append(h("p", { class: "lead" }, "Объём: " + nw + " слов" + (t.vpr ? " вместе с заголовком" : "") + ", предложений: " + sents.length + "." + (t.q ? " Четверть: " + t.q + "." : "")),
      h("h2", null, "Текст"), refText(t.raw, false),
      h("h2", null, "По предложениям и смысловым отрезкам"),
      h("ol", { class: "tasks" }, sents.map((s) => h("li", null, h("span", { class: "snt" }, chunksOf(s).join(" / ")), " ", sayBtn(s)))),
      h("div", { class: "box" }, h("h2", null, "Порядок диктовки"), orderList()));
    const ms = marksOf(t.raw);
    if (ms.length) wrap.append(h("h2", null, "Орфограммы в тексте"),
      h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "Слово"), h("th", null, "Орфограмма"), h("th", null, "Как проверить"))),
        h("tbody", null, ms.map((m) => h("tr", null, h("td", null, m.word), h("td", null, R[m.rule].name), h("td", null, R[m.rule].tip))))));
    if (t.tasks) wrap.append(h("h2", null, "Грамматические задания и ответы"), h("ol", { class: "tasks" }, t.tasks.map((x) => h("li", null, h("p", null, x.q), h("p", { class: "ans ok" }, "Ответ: " + x.a)))));
    if (t.vpr) {
      wrap.append(h("h2", null, "Задания по тексту"),
        h("ol", { class: "tasks", start: "2" },
          h("li", null, "Найди в тексте одно предложение с однородными " + t.vpr.kind + ". Выпиши это предложение и подчеркни в нём однородные " + (t.vpr.kind === "сказуемыми" ? "сказуемые" : "подлежащие") + "."),
          h("li", null, "Выпиши из текста " + t.vpr.t3.n + "-е предложение. 1) Подчеркни в нём главные члены. 2) Над каждым словом напиши, какой частью речи оно является.")),
        vprKey(t), h("h2", null, "Критерии оценивания"), vprTable());
    } else wrap.append(h("h2", null, "Нормы оценки"), gradeTable());
    return wrap;
  }
  function printSheet() {
    const root = document.documentElement;
    root.classList.add("dk-print");
    const off = () => { root.classList.remove("dk-print"); window.removeEventListener("afterprint", off); };
    window.addEventListener("afterprint", off);
    window.print();
  }

  /* ---------- маршрутизация внутри раздела ---------- */
  app.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    cur = a.getAttribute("href").replace(/^#/, "") || "/";
    route();
  });
  function route(keepScroll) {
    runId++;
    Voice.stop();
    if (skipWait) skipWait();
    const p = cur.replace(/^\/?/, "").split("/");
    let view;
    if (!p[0]) view = home();
    else if (p[0] === "t") view = typePage(p[1]);
    else if (p[0] === "r") view = runPage(p[1], p[2]);
    else if (p[0] === "teacher") view = p[1] ? teacherPage(p[1]) : teacherHome();
    else view = notFound();
    app.innerHTML = "";
    app.dataset.mode = mode;
    app.append(view);
    if (!firstRoute && keepScroll !== true) host.scrollIntoView({ behavior: "auto", block: "start" });
    firstRoute = false;
  }
  window.dictantyGo = (path) => { cur = path || "/"; route(); };
  window.dictantyMode = (m) => { mode = m === "screen" ? "screen" : "paper"; ls.set("mode", mode); route(true); };
  route();
})();
