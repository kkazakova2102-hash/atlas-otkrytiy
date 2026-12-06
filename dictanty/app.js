(function () {
  "use strict";
  const D = window.DICT, R = D.RULES;
  const host = document.getElementById("dictanty-root");
  if (!host) return;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<link rel="stylesheet" href="./dictanty/style.css"><div id="app" class="dk"></div>';
  const app = shadow.getElementById("app");
  let cur = "/";
  let firstRoute = true;

  /* ---------- утилиты ---------- */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      e.append(c.nodeType ? c : document.createTextNode(c));
    }
    return e;
  }
  const strip = (raw) => raw.replace(/\{([^|}]+)\|[^}]+\}/g, "$1");
  const sentences = (raw) => raw.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  const countWords = (t) => (t.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || []).length;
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
  const store = {
    get() { try { return JSON.parse(localStorage.getItem("dict4:best") || "{}"); } catch (e) { return {}; } },
    set(k, v) {
      try {
        const b = this.get();
        if (!b[k] || v > b[k]) { b[k] = v; localStorage.setItem("dict4:best", JSON.stringify(b)); }
      } catch (e) { /* без сохранения */ }
    }
  };

  /* ---------- озвучка ---------- */
  let runId = 0;
  const TTS = {
    ok: "speechSynthesis" in window && "SpeechSynthesisUtterance" in window,
    voice: null,
    init() {
      if (!this.ok) return;
      const pick = () => { this.voice = speechSynthesis.getVoices().find((v) => /^ru/i.test(v.lang)) || null; };
      pick();
      speechSynthesis.onvoiceschanged = pick;
    },
    speak(text, rate) {
      return new Promise((res) => {
        if (!this.ok) return res(false);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "ru-RU";
        if (this.voice) u.voice = this.voice;
        u.rate = rate || 0.9;
        u.onend = () => res(true);
        u.onerror = () => res(false);
        speechSynthesis.speak(u);
      });
    },
    stop() { if (this.ok) speechSynthesis.cancel(); }
  };
  TTS.init();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function voiceNote() {
    if (!TTS.ok) return h("p", { class: "note warn" }, "В этом браузере нет озвучки. Текст будет показываться на экране, а при работе с классом читает учитель.");
    return h("p", { class: "note" }, "Озвучка работает средствами браузера. Если звука нет, проверьте громкость и русский голос в настройках устройства — текст при этом тоже показывается.");
  }

  /* ---------- разбор и сравнение ---------- */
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
  const gradeWords = { 5: "Отлично", 4: "Хорошо", 3: "Удовлетворительно", 2: "Нужно потренироваться" };

  function renderDiff(ops) {
    const box = h("p", { class: "diff" });
    ops.forEach((x) => {
      let n;
      if (x.t === "ok") {
        n = h("span", { class: x.punct ? "d-punct" : "d-ok", title: x.punct ? "Проверь знаки препинания" : null }, x.o.lead + x.o.w + x.o.trail);
      } else if (x.t === "sub") {
        n = h("span", { class: "d-err" }, h("del", null, x.s.w), " ", h("b", null, x.o.w), x.o.trail);
      } else if (x.t === "del") {
        n = h("span", { class: "d-miss", title: "Слово пропущено" }, "[пропущено: " + x.o.w + "]");
      } else {
        n = h("del", { class: "d-extra", title: "Лишнее слово" }, x.s.w);
      }
      box.append(n, " ");
    });
    return box;
  }

  function resultBlock(res, label) {
    const b = h("div", { class: "result" },
      h("div", { class: "grade g" + res.grade }, h("span", { class: "gnum" }, String(res.grade)), h("span", { class: "gtxt" }, gradeWords[res.grade])),
      h("ul", { class: "stats" },
        h("li", null, "Орфографических ошибок: ", h("b", null, String(res.o))),
        h("li", null, "Пунктуационных ошибок: ", h("b", null, String(res.p)))),
      h("p", { class: "legend" }, h("span", { class: "d-err" }, "красным"), " — слово записано неверно (зачёркнуто твоё, жирным — верное), ",
        h("span", { class: "d-miss" }, "пропущено"), ", ", h("del", { class: "d-extra" }, "лишнее"), ", ",
        h("span", { class: "d-punct" }, "оранжевым"), " — знак препинания.")
    );
    b.append(renderDiff(res.ops));
    if (label) b.prepend(h("h3", null, label));
    return b;
  }

  function explainList(raw) {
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
    return h("details", { class: "box", open: true }, h("summary", null, "Орфограммы в тексте и как их проверять"), ul);
  }

  function normAns(s) {
    return s.toLowerCase().replace(/ё/g, "е").replace(/[«»"]/g, "").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  }

  /* ---------- плеер диктовки ---------- */
  function player(t, onCheck, opts) {
    opts = opts || {};
    const sents = sentences(strip(t.raw));
    let idx = -1, busy = false, started = false;
    const myRun = runId;
    const alive = () => myRun === runId;
    const status = h("div", { class: "pl-status", role: "status", "aria-live": "polite" }, "Нажми «Послушать весь текст».");
    const ta = h("textarea", { rows: 9, placeholder: "Записывай здесь под диктовку…", spellcheck: "false", autocomplete: "off", autocapitalize: "off", "aria-label": "Твоя запись диктанта" });
    const bAll = h("button", { class: "btn" }, "1. Послушать весь текст");
    const bSent = h("button", { class: "btn" }, "2. Начать диктовку");
    const bAgain = h("button", { class: "btn ghost", disabled: true }, "Повторить предложение");
    const bFinal = h("button", { class: "btn ghost", disabled: true }, "3. Прочитать текст для проверки");
    const bCheck = h("button", { class: "btn primary" }, "Проверить");
    const bStop = h("button", { class: "btn ghost" }, "Остановить звук");

    function lock(v) { busy = v; [bAll, bSent, bAgain, bFinal].forEach((b) => (b.dataset.busy = v ? "1" : "")); }
    async function say(text, rate, show) {
      if (!alive()) return;
      if (show) status.textContent = show;
      const ok = await TTS.speak(text, rate);
      if (!ok && TTS.ok === false) { status.textContent = text; await sleep(Math.min(6000, 1200 + text.length * 60)); }
    }
    async function dictate() {
      if (busy) return;
      lock(true);
      const s = sents[idx];
      status.textContent = "Предложение " + (idx + 1) + " из " + sents.length + ". Слушай.";
      await say(s, 0.9);
      if (!alive()) return;
      await sleep(900);
      status.textContent = "Предложение " + (idx + 1) + " из " + sents.length + ". Записывай.";
      const parts = s.split(/(?<=,)\s+/);
      for (const p of parts) { if (!alive()) return; await say(p, 0.7); await sleep(1500 + p.length * 70); }
      status.textContent = "Предложение " + (idx + 1) + " из " + sents.length + ". Проверь написанное.";
      await say(s, 0.9);
      lock(false);
      bAgain.disabled = false;
      bSent.textContent = idx + 1 < sents.length ? "Следующее предложение" : "Диктовка закончена";
      bSent.disabled = idx + 1 >= sents.length;
      bFinal.disabled = idx + 1 < sents.length;
      if (idx + 1 >= sents.length) status.textContent = "Предложения закончились. Нажми «3. Прочитать текст для проверки».";
    }
    bAll.onclick = async () => {
      if (busy) return;
      lock(true);
      status.textContent = "Слушай весь текст внимательно.";
      await say(strip(t.raw), 0.9, "Слушай весь текст внимательно. Пока не пиши.");
      lock(false);
      status.textContent = "Теперь нажми «2. Начать диктовку».";
    };
    bSent.onclick = () => {
      if (busy) return;
      if (idx + 1 >= sents.length) return;
      idx++; started = true;
      dictate();
    };
    bAgain.onclick = () => { if (!busy && idx >= 0) dictate(); };
    bFinal.onclick = async () => {
      if (busy) return;
      lock(true);
      for (let i = 0; i < sents.length; i++) {
        if (!alive()) return;
        status.textContent = "Проверяй запись: предложение " + (i + 1) + " из " + sents.length + ".";
        await say(sents[i], 0.85);
        await sleep(2500 + sents[i].length * 40);
      }
      status.textContent = "Проверь запись ещё раз и нажми «Проверить».";
      lock(false);
    };
    bStop.onclick = () => { TTS.stop(); lock(false); };
    bCheck.onclick = () => {
      TTS.stop();
      if (!ta.value.trim()) { status.textContent = "Сначала запиши текст."; return; }
      onCheck(ta.value);
    };
    return h("div", { class: "player" }, voiceNote(),
      h("div", { class: "pl-btns" }, bAll, bSent, bAgain, bFinal, bStop),
      status, ta, h("div", { class: "pl-btns" }, bCheck));
  }

  /* ---------- викторина «объясни орфограмму» ---------- */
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
          class: "btn opt",
          onclick: (ev) => {
            if (fb.dataset.done) return;
            fb.dataset.done = "1";
            const ok = k === m.rule;
            if (ok) right++;
            ev.target.classList.add(ok ? "good" : "bad");
            [...ev.target.parentNode.children].forEach((b) => { if (b.dataset.k === m.rule) b.classList.add("good"); });
            fb.append(h("p", { class: ok ? "ok" : "no" }, ok ? "Верно. " : "Не совсем. Правильно: " + R[m.rule].name + ". "), h("p", { class: "tip" }, R[m.rule].tip),
              h("button", { class: "btn primary", onclick: () => { i++; show(); } }, i + 1 < marks.length ? "Дальше" : "Готово"));
          }, "data-k": k
        }, R[k].name))),
        fb);
    }
    show();
    return box;
  }

  /* ---------- главная страница ---------- */
  const itemsOf = {
    slovar: () => D.vocab.map((v) => ({ id: v.id, title: v.title, meta: v.words.length + " слов" })),
    zritelnyj: () => ["z1", "z2", "z3"].map((id) => ({ id, title: D.texts[id].title, meta: countWords(strip(D.texts[id].raw)) + " слов" })),
    preduprezhdayushchij: () => ["p1", "p2", "p3"].map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    vyborochnyj: () => D.select.map((s) => ({ id: s.id, title: s.title, meta: "найди слова" })),
    raspredelitelnyj: () => D.sort.map((s) => ({ id: s.id, title: s.title, meta: s.items.length + " слов" })),
    kommentirovannyj: () => ["c1", "c2", "c3"].map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    obyasnitelnyj: () => ["e1", "e2"].map((id) => ({ id, title: D.texts[id].title, meta: D.texts[id].topic })),
    tvorcheskij: () => D.creative.map((c) => ({ id: c.id, title: c.title, meta: c.type === "free" ? "сочинение-продолжение" : c.items.length + " предложений" })),
    kontrolnyj: () => ["k1", "k2", "k3", "k4"].map((id, n) => ({ id, title: D.texts[id].title, meta: (n + 1) + " четверть · " + countWords(strip(D.texts[id].raw)) + " слов" }))
  };
  const teacherIds = () => {
    const out = [];
    D.types.forEach((t) => itemsOf[t.id]().forEach((it) => {
      if (D.texts[it.id] || D.vocab.find((v) => v.id === it.id)) out.push({ type: t, ...it });
    }));
    return out;
  };

  function gradeTable() {
    return h("table", { class: "norms" },
      h("thead", null, h("tr", null, h("th", null, "Отметка"), h("th", null, "Контрольный диктант"), h("th", null, "Словарный диктант"))),
      h("tbody", null,
        h("tr", null, h("td", null, "«5»"), h("td", null, "нет ошибок"), h("td", null, "нет ошибок")),
        h("tr", null, h("td", null, "«4»"), h("td", null, "до 3 ошибок: не больше 2 орфографических и 2 пунктуационных"), h("td", null, "1 ошибка")),
        h("tr", null, h("td", null, "«3»"), h("td", null, "4–5 ошибок"), h("td", null, "2 ошибки")),
        h("tr", null, h("td", null, "«2»"), h("td", null, "6 и более ошибок"), h("td", null, "3 и более ошибок"))));
  }

  function home() {
    const best = store.get();
    const grid = h("div", { class: "grid" }, D.types.map((t) => h("a", { class: "tile", href: "#/t/" + t.id },
      h("span", { class: "tbadge" }, t.icon),
      h("span", { class: "tname" }, t.num + ". " + t.name),
      h("span", { class: "tsub" }, t.sub),
      h("span", { class: "tmin" }, t.min))));
    return h("div", null,
      h("section", { class: "hero" },
        h("p", { class: "eyebrow" }, "Русский язык · 4 класс"),
        h("h1", null, "Диктанты"),
        h("p", { class: "lead" }, "Девять видов диктантов по орфографии: слушай, запоминай, ищи орфограммы, объясняй, сочиняй. У каждого вида есть своя организация работы, а для учителя — режим диктовки по правилам методики."),
        h("p", null, h("a", { class: "btn primary", href: "#types" }, "Выбрать вид диктанта"), " ", h("a", { class: "btn ghost", href: "#/teacher" }, "Режим учителя"))),
      h("section", { id: "types" }, h("h2", null, "Виды диктантов"), grid),
      h("section", null, h("h2", null, "Как оценивается работа"), gradeTable(),
        h("p", { class: "note" }, "Нормы ориентировочные и соответствуют типовым критериям оценивания для начальной школы. Если в вашей школе утверждены другие, используйте их при оценке.")),
      h("section", null, h("h2", null, "Как устроена подборка"),
        h("ul", { class: "plain" },
          h("li", null, "Тексты написаны специально для подборки, объём контрольных соответствует нормам 4 класса: 62–79 слов."),
          h("li", null, "Под каждым видом диктанта есть описание порядка проведения."),
          h("li", null, "Работа проверяется автоматически: приложение показывает, где ошибка, и объясняет орфограмму."),
          h("li", null, "Озвучка использует голос устройства. Если голоса нет, текст показывается на экране."))));
  }

  /* ---------- страница вида диктанта ---------- */
  function typePage(id) {
    const t = D.types.find((x) => x.id === id);
    if (!t) return notFound();
    const best = store.get();
    const items = itemsOf[id]();
    return h("div", null,
      crumbs([["#/", "Диктанты"], [null, t.name]]),
      h("h1", null, t.num + ". " + t.name),
      h("p", { class: "lead" }, t.desc),
      h("section", { class: "box" }, h("h2", null, "Как проводится"),
        h("ol", { class: "steps" }, t.how.map((s) => h("li", null, s))),
        h("p", { class: "note" }, "Примерное время: " + t.min)),
      h("section", null, h("h2", null, "Выбери диктант"),
        h("div", { class: "list" }, items.map((it) => h("a", { class: "item", href: "#/r/" + id + "/" + it.id },
          h("span", { class: "ititle" }, it.title), h("span", { class: "imeta" }, it.meta),
          best[id + ":" + it.id] ? h("span", { class: "ibest" }, "Лучший результат: " + best[id + ":" + it.id]) : null)))));
  }
  function crumbs(list) {
    return h("div", { class: "crumbs", role: "navigation", "aria-label": "Навигация по диктантам" }, list.map((c, i) => [i ? " / " : "", c[0] ? h("a", { href: c[0] }, c[1]) : h("span", null, c[1])]));
  }
  function notFound() { return h("div", null, h("h1", null, "Страница не найдена"), h("p", null, h("a", { href: "#/" }, "Вернуться к списку диктантов"))); }

  /* ---------- виды работы ---------- */
  function runPage(type, id) {
    const t = D.types.find((x) => x.id === type);
    if (!t) return notFound();
    const wrap = h("div", null, crumbs([["#/", "Диктанты"], ["#/t/" + type, t.name], [null, ""]]));
    const body = h("div", { id: "run" });
    let title = id;
    const fns = { slovar: runVocab, zritelnyj: runVisual, preduprezhdayushchij: runPrep, vyborochnyj: runSelect, raspredelitelnyj: runSort, kommentirovannyj: runComment, obyasnitelnyj: runExplain, tvorcheskij: runCreative, kontrolnyj: runControl };
    const fn = fns[type];
    const info = itemsOf[type]().find((x) => x.id === id);
    if (!info || !fn) return notFound();
    title = info.title;
    wrap.querySelector(".crumbs span").textContent = title;
    wrap.append(h("h1", null, title), h("p", { class: "lead" }, t.sub), body);
    fn(body, id, type);
    wrap.append(h("p", { class: "after" }, h("a", { class: "btn ghost", href: "#/t/" + type }, "К списку"), " ",
      (D.texts[id] || D.vocab.find((v) => v.id === id)) ? h("a", { class: "btn ghost", href: "#/teacher/" + id }, "Открыть в режиме учителя") : null));
    return wrap;
  }

  function finish(type, id, res, note) { store.set(type + ":" + id, res); }

  /* 1. Словарный */
  function runVocab(root, id, type) {
    const v = D.vocab.find((x) => x.id === id);
    const words = v.words.map((w) => ({ show: w, plain: w.replace(/[[\]]/g, ""), gap: w.replace(/\[[^\]]+\]/g, "…") }));
    const myRun = runId;
    let i = 0;
    const answers = [];
    root.append(voiceNote());
    const stage = h("div", { class: "stage" });
    root.append(stage);
    async function ask() {
      stage.innerHTML = "";
      if (i >= words.length) return done();
      const w = words[i];
      const inp = h("input", { type: "text", class: "word-input", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "Запиши слово" });
      const hear = h("button", { class: "btn", onclick: () => speak() }, "Послушать ещё раз");
      const next = h("button", { class: "btn primary", onclick: () => { answers.push(inp.value.trim()); i++; ask(); } }, i + 1 < words.length ? "Дальше" : "Завершить");
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") next.click(); });
      stage.append(h("p", { class: "q-prog" }, "Слово " + (i + 1) + " из " + words.length),
        !TTS.ok ? h("p", { class: "gapword" }, w.gap) : null, inp, h("div", { class: "pl-btns" }, hear, next));
      async function speak() { if (myRun !== runId) return; await TTS.speak(w.plain, 0.75); }
      speak();
      inp.focus();
    }
    function done() {
      let err = 0;
      const rows = words.map((w, k) => {
        const ok = key(answers[k] || "") === key(w.plain);
        if (!ok) err++;
        const hl = w.show.replace(/\[([^\]]+)\]/g, "<mark>$1</mark>");
        const tr = h("tr", { class: ok ? "r-ok" : "r-bad" }, h("td", null, String(k + 1)), h("td", null, answers[k] || "—"), h("td"));
        tr.lastChild.innerHTML = hl;
        return tr;
      });
      const grade = err === 0 ? 5 : err === 1 ? 4 : err === 2 ? 3 : 2;
      finish(type, id, grade);
      stage.innerHTML = "";
      stage.append(
        h("div", { class: "result" }, h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, gradeWords[grade])),
          h("p", null, "Ошибок: " + err + " из " + words.length + ". Буква, которую надо запомнить, выделена.")),
        h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "№"), h("th", null, "Твоя запись"), h("th", null, "Верно"))), h("tbody", null, rows)),
        h("p", null, h("button", { class: "btn primary", onclick: () => { i = 0; answers.length = 0; ask(); } }, "Пройти ещё раз")));
    }
    stage.append(h("div", { class: "intro" }, h("p", null, "Слово прозвучит один раз. Запиши его так, как нужно писать. Повторить можно кнопкой."),
      h("button", { class: "btn primary", onclick: () => ask() }, "Начать")));
  }

  /* общие функции результата текстового диктанта */
  function textResult(root, type, id, t, studentText, extra) {
    const res = evaluate(strip(t.raw), studentText);
    finish(type, id, res.grade);
    const out = h("div", { class: "results" }, resultBlock(res, "Результат"));
    const ex = explainList(t.raw);
    if (ex) out.append(ex);
    if (extra) out.append(extra(res));
    root.append(out);
    out.scrollIntoView({ behavior: "smooth", block: "start" });
    return res;
  }

  /* 9. Контрольный */
  function runControl(root, id, type) {
    const t = D.texts[id];
    root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Объём: "), countWords(strip(t.raw)) + " слов. ", t.q ? h("b", null, "Четверть: ") : null, t.q ? t.q + ". " : null, h("br"), "Сначала прослушай весь текст, затем записывай предложения. Каждое предложение прозвучит целиком, затем медленно по частям, затем ещё раз целиком.")));
    const slot = h("div");
    root.append(player(t, (txt) => {
      slot.innerHTML = "";
      textResult(slot, type, id, t, txt, () => {
        const tasks = h("div", { class: "box" }, h("h3", null, "Грамматические задания"),
          h("ol", { class: "tasks" }, t.tasks.map((x) => h("li", null, h("p", null, x.q), h("details", null, h("summary", null, "Показать ответ"), h("p", { class: "ans" }, x.a))))));
        return tasks;
      });
    }), slot);
  }

  /* 3. Предупредительный */
  function runPrep(root, id, type) {
    const t = D.texts[id];
    const parts = t.raw.split(/(\{[^|}]+\|[^}]+\})/);
    const tipBox = h("div", { class: "tipbox", role: "status" }, "Нажимай на выделенные слова: появится объяснение.");
    const textEl = h("p", { class: "bigtext" });
    parts.forEach((p) => {
      const m = p.match(/^\{([^|}]+)\|([^}]+)\}$/);
      if (m) textEl.append(h("button", { class: "mk", onclick: () => { tipBox.innerHTML = ""; tipBox.append(h("b", null, m[1] + ": "), R[m[2]].name + ". ", h("span", { class: "tip" }, R[m[2]].tip)); } }, m[1]));
      else textEl.append(p);
    });
    const dictSlot = h("div");
    const start = h("button", { class: "btn primary", onclick: () => {
      prep.remove();
      dictSlot.append(h("div", { class: "box" }, h("p", null, "Теперь текст скрыт. Слушай диктовку и записывай. Помни о разобранных орфограммах.")),
        player(t, (txt) => { const rs = h("div"); dictSlot.querySelectorAll(".results").forEach((n) => n.remove()); textResult(dictSlot, type, id, t, txt); }));
    } }, "Я разобрал(а) орфограммы — начать диктовку");
    const prep = h("div", { class: "box" }, h("h3", null, "Тема: " + t.topic), h("p", null, "Сначала разбери текст. Выделенные слова — орфограммы."), textEl, tipBox, h("p", null, start));
    root.append(prep, dictSlot);
  }

  /* 2. Зрительный */
  function runVisual(root, id, type) {
    const t = D.texts[id];
    const secs = Math.max(30, Math.round(countWords(strip(t.raw)) * 1.3));
    const stage = h("div", { class: "box" });
    const dictSlot = h("div");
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
      stage.append(h("p", null, h("button", { class: "btn ghost", onclick: () => { clearInterval(iv); hide(); } }, "Я запомнил(а) — скрыть текст")));
      function hide() {
        stage.innerHTML = "";
        stage.append(h("p", null, "Текст скрыт. Запиши его по памяти."));
        const ta = h("textarea", { rows: 9, spellcheck: "false", autocomplete: "off", "aria-label": "Запись по памяти" });
        stage.append(ta, h("p", null, h("button", { class: "btn primary", onclick: () => { if (!ta.value.trim()) return; dictSlot.innerHTML = ""; textResult(dictSlot, type, id, t, ta.value); } }, "Проверить")));
        ta.focus();
      }
    } }, "Показать текст (" + secs + " секунд)");
    stage.append(h("p", null, "Ты увидишь текст на " + secs + " секунд. Затем он исчезнет, и нужно будет написать его по памяти."), start);
    root.append(stage, dictSlot);
  }

  /* 4. Выборочный */
  function runSelect(root, id, type) {
    const s = D.select.find((x) => x.id === id);
    const segs = s.raw.split(/(\{[^|}]+\|[^}]+\})/);
    const btns = [];
    const textEl = h("p", { class: "bigtext sel" });
    segs.forEach((seg) => {
      const m = seg.match(/^\{([^|}]+)\|[^}]+\}$/);
      if (m) { const b = mkBtn(m[1], true); textEl.append(b); }
      else seg.split(/([\p{L}][\p{L}-]*)/u).forEach((p, i) => { if (i % 2) textEl.append(mkBtn(p, false)); else textEl.append(p); });
    });
    function mkBtn(w, target) {
      const b = h("button", { class: "tok", "aria-pressed": "false", onclick: () => { b.classList.toggle("on"); b.setAttribute("aria-pressed", b.classList.contains("on") ? "true" : "false"); } }, w);
      b.dataset.target = target ? "1" : "";
      btns.push(b);
      return b;
    }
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
      const err = missed + wrong;
      const grade = err === 0 ? 5 : err === 1 ? 4 : err === 2 ? 3 : 2;
      finish(type, id, grade);
      check.disabled = true;
      slot.innerHTML = "";
      slot.append(h("div", { class: "result" }, h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, gradeWords[grade])),
        h("p", null, "Найдено: " + found + " из " + total + ". Пропущено: " + missed + ". Лишних: " + wrong + "."),
        h("p", { class: "legend" }, h("span", { class: "good-t" }, "зелёным"), " — найдено верно, ", h("span", { class: "miss-t" }, "оранжевым с рамкой"), " — пропущено, ", h("span", { class: "bad-t" }, "красным"), " — выбрано лишнее."),
        h("div", { class: "box" }, h("b", null, "Объяснение. "), s.why)));
    } }, "Проверить");
    root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Задание: "), s.task), h("p", { class: "note" }, "Нажимай на слова, чтобы выбрать или снять выбор.")), textEl, h("p", null, check, " ", h("button", { class: "btn ghost", onclick: () => route() }, "Начать заново")), slot);
  }

  /* 5. Распределительный */
  function runSort(root, id, type) {
    const s = D.sort.find((x) => x.id === id);
    const items = shuffle(s.items.map((it, n) => ({ w: it[0], c: it[1], n })));
    const place = {}; // n -> col
    let sel = null;
    const pool = h("div", { class: "pool", "aria-label": "Слова" });
    const cols = s.cols.map((name, ci) => ({ ci, el: h("div", { class: "col", tabindex: "0", role: "button", "aria-label": "Столбик: " + name, onclick: () => drop(ci), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); drop(ci); } } }, h("h3", null, name), h("div", { class: "cl" })) }));
    const chips = {};
    items.forEach((it) => {
      const b = h("button", { class: "chip", onclick: () => pick(it.n) }, it.w);
      chips[it.n] = b; pool.append(b);
    });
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
      cols[ci].el.querySelector(".cl").append(chips[sel]);
      sel = null;
    }
    const slot = h("div");
    const check = h("button", { class: "btn primary", onclick: () => {
      if (Object.keys(place).length < items.length) { slot.innerHTML = ""; slot.append(h("p", { class: "note warn" }, "Сначала распредели все слова: выбери слово, затем нажми на нужный столбик.")); return; }
      let err = 0;
      items.forEach((it) => { const ok = place[it.n] === it.c; chips[it.n].classList.add(ok ? "good" : "bad"); if (!ok) { err++; chips[it.n].title = "Верно: " + s.cols[it.c]; chips[it.n].textContent = it.w + " → " + s.cols[it.c]; } });
      root.dataset.locked = "1"; check.disabled = true;
      const grade = err === 0 ? 5 : err <= 1 ? 4 : err <= 3 ? 3 : 2;
      finish(type, id, grade);
      slot.innerHTML = "";
      slot.append(h("div", { class: "result" }, h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, gradeWords[grade])),
        h("p", null, "Ошибок: " + err + " из " + items.length + ". У неверных слов указан правильный столбик."),
        h("div", { class: "box" }, h("b", null, "Правило. "), s.why)));
    } }, "Проверить");
    root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Задание: "), s.task), h("p", { class: "note" }, "Нажми на слово, затем на нужный столбик. Чтобы вернуть слово, нажми на него ещё раз.")),
      pool, h("div", { class: "cols c" + cols.length }, cols.map((c) => c.el)), h("p", null, check, " ", h("button", { class: "btn ghost", onclick: () => route() }, "Начать заново")), slot);
  }

  /* 6. Комментированный */
  function runComment(root, id, type) {
    const t = D.texts[id];
    const rawS = sentences(t.raw);
    let i = 0, o = 0, p = 0, qr = 0, qt = 0;
    const myRun = runId;
    const stage = h("div");
    root.append(voiceNote(), h("div", { class: "box" }, h("p", null, "Работаем по предложениям. Сначала слушаешь и записываешь предложение, затем объясняешь орфограммы в выделенных словах.")), stage);
    function step() {
      stage.innerHTML = "";
      if (i >= rawS.length) return summary();
      const plain = strip(rawS[i]);
      const marks = marksOf(rawS[i]).map((m) => ({ ...m, sentence: plain }));
      const status = h("p", { class: "pl-status", role: "status" }, "Предложение " + (i + 1) + " из " + rawS.length + ".");
      const ta = h("textarea", { rows: 2, spellcheck: "false", autocomplete: "off", "aria-label": "Запись предложения" });
      const hear = async () => { if (myRun !== runId) return; if (!TTS.ok) { status.textContent = plain; return; } await TTS.speak(plain, 0.85); };
      const out = h("div");
      const chk = h("button", { class: "btn primary", onclick: () => {
        if (!ta.value.trim()) return;
        chk.disabled = true; ta.disabled = true;
        const res = evaluate(plain, ta.value);
        o += res.o; p += res.p;
        out.append(resultBlock(res, "Проверка предложения"));
        if (marks.length) {
          out.append(h("h3", null, "Объясни орфограммы"), commentQuiz(marks, (r, tot) => { qr += r; qt += tot; out.append(h("p", null, h("button", { class: "btn primary", onclick: () => { i++; step(); } }, i + 1 < rawS.length ? "Следующее предложение" : "Показать итог"))); }, false));
        } else out.append(h("p", null, h("button", { class: "btn primary", onclick: () => { i++; step(); } }, "Дальше")));
      } }, "Проверить предложение");
      stage.append(status, h("p", null, h("button", { class: "btn", onclick: hear }, "Послушать предложение")), ta, h("p", null, chk), out);
      hear();
    }
    function summary() {
      const grade = gradeOf(o, p);
      finish(type, id, grade);
      stage.append(h("div", { class: "result" }, h("h3", null, "Итог"), h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, gradeWords[grade])),
        h("p", null, "Орфографических ошибок: " + o + ", пунктуационных: " + p + "."),
        h("p", null, "Орфограммы объяснены верно: " + qr + " из " + qt + "."),
        h("p", null, h("button", { class: "btn primary", onclick: () => { i = o = p = qr = qt = 0; step(); } }, "Пройти ещё раз"))));
    }
    step();
  }

  /* 7. Объяснительный */
  function runExplain(root, id, type) {
    const t = D.texts[id];
    const slot = h("div");
    root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Тема: "), t.topic + ". Сначала запиши текст под диктовку, затем объясни орфограммы.")),
      player(t, (txt) => {
        slot.innerHTML = "";
        const res = evaluate(strip(t.raw), txt);
        finish(type, id, res.grade);
        slot.append(resultBlock(res, "Результат записи"));
        const marks = marksOf(t.raw).map((m) => ({ ...m, sentence: sentences(strip(t.raw)).find((s) => s.includes(m.word)) || "" }));
        slot.append(h("h3", null, "Теперь объясни орфограммы"), commentQuiz(marks, (r, tot) => slot.append(h("div", { class: "result" }, h("p", null, "Орфограммы объяснены верно: " + r + " из " + tot + ".")))), true);
        slot.scrollIntoView({ behavior: "smooth" });
      }), slot);
  }

  /* 8. Творческий */
  function runCreative(root, id, type) {
    const c = D.creative.find((x) => x.id === id);
    if (c.type === "transform") {
      const inputs = [];
      const slot = h("div");
      const list = h("ol", { class: "tasks" }, c.items.map((it, n) => {
        const inp = h("input", { type: "text", class: "wide", autocomplete: "off", spellcheck: "false", "aria-label": "Ответ " + (n + 1) });
        inputs.push(inp);
        return h("li", null, h("p", null, it.src), inp, h("p", { class: "ans", hidden: true }));
      }));
      const check = h("button", { class: "btn primary", onclick: () => {
        let ok = 0;
        c.items.forEach((it, n) => {
          const good = it.ans.some((a) => normAns(a) === normAns(inputs[n].value));
          const lbl = list.children[n].querySelector(".ans");
          lbl.hidden = false;
          lbl.className = "ans " + (good ? "ok" : "no");
          lbl.textContent = good ? "Верно" : "Образец: " + it.ans[0];
          if (good) ok++;
        });
        const err = c.items.length - ok;
        const grade = err === 0 ? 5 : err <= 1 ? 4 : err <= 2 ? 3 : 2;
        finish(type, id, grade);
        check.disabled = true;
        slot.innerHTML = "";
        slot.append(h("div", { class: "result" }, h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, gradeWords[grade])), h("p", null, "Верно: " + ok + " из " + c.items.length + "."), h("div", { class: "box" }, c.why)));
      } }, "Проверить");
      root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Задание: "), c.task), h("p", { class: "note" }, "Знаки препинания и заглавные буквы тоже важны. Буквы е и ё приложение считает одинаковыми.")), list, h("p", null, check), slot);
    } else {
      const ta = h("textarea", { rows: 9, spellcheck: "false", "aria-label": "Продолжение рассказа" });
      ta.value = c.start;
      const counter = h("p", { class: "note", role: "status" });
      const upd = () => { const txt = ta.value.slice(c.start.length); counter.textContent = "Предложений: " + (txt.match(/[.!?…]+/g) || []).length + ". Слов в продолжении: " + countWords(txt) + "."; };
      ta.addEventListener("input", upd); upd();
      const boxes = c.checks.map((x) => h("label", { class: "chk" }, h("input", { type: "checkbox" }), " " + x));
      const out = h("div");
      const fin = h("button", { class: "btn primary", onclick: () => {
        const n = boxes.filter((b) => b.querySelector("input").checked).length;
        const grade = n === c.checks.length ? 5 : n >= c.checks.length - 1 ? 4 : n >= 3 ? 3 : 2;
        finish(type, id, grade);
        out.innerHTML = "";
        out.append(h("div", { class: "result" }, h("div", { class: "grade g" + grade }, h("span", { class: "gnum" }, String(grade)), h("span", { class: "gtxt" }, "Самооценка")), h("p", null, "Выполнено критериев: " + n + " из " + c.checks.length + ". Покажи работу учителю: он оценит и текст, и орфографию.")));
      } }, "Оценить себя");
      root.append(h("div", { class: "box" }, h("p", null, h("b", null, "Задание: "), c.task)), ta, counter, h("div", { class: "box" }, h("h3", null, "Проверь себя по критериям"), boxes), h("p", null, fin), out);
    }
  }

  /* ---------- режим учителя ---------- */
  function teacherHome() {
    const groups = D.types.map((t) => {
      const its = itemsOf[t.id]().filter((it) => D.texts[it.id] || D.vocab.find((v) => v.id === it.id));
      if (!its.length) return null;
      return h("section", null, h("h2", null, t.num + ". " + t.name), h("ul", { class: "plain" }, its.map((it) => h("li", null, h("a", { href: "#/teacher/" + it.id }, it.title), " — " + it.meta))));
    });
    return h("div", null, crumbs([["#/", "Диктанты"], [null, "Режим учителя"]]), h("h1", null, "Режим учителя"),
      h("p", { class: "lead" }, "Диктовка по правилам методики: предложение читается целиком, затем по частям, затем ещё раз для проверки. Для каждого текста можно распечатать лист с ключом."),
      h("section", { class: "box" }, h("h2", null, "Порядок диктовки (контрольной и обучающей)"), orderList()),
      groups);
  }
  function orderList() {
    return h("ol", { class: "steps" },
      h("li", null, "Сообщите цель работы и прочитайте весь текст медленно и выразительно."),
      h("li", null, "Читайте каждое предложение дважды: первый раз для понимания, второй — для записи. Дети пишут только после того, как предложение дочитано до конца."),
      h("li", null, "Слова с неизученными орфограммами заранее запишите на доске и проговаривайте при диктовке."),
      h("li", null, "После записи прочитайте весь текст ещё раз с паузами после каждого предложения для самопроверки."),
      h("li", null, "Грамматические задания запишите на доске до урока, прочитайте и прокомментируйте. Выполняются самостоятельно."),
      h("li", null, "Со звонком соберите работы."));
  }
  function teacherPage(id) {
    const v = D.vocab.find((x) => x.id === id);
    const t = D.texts[id];
    if (!v && !t) return notFound();
    const title = v ? v.title : t.title;
    const wrap = h("div", { class: "print-area" }, crumbs([["#/", "Диктанты"], ["#/teacher", "Режим учителя"], [null, title]]), h("h1", null, title));
    const bar = h("p", { class: "noprint" }, h("button", { class: "btn primary", onclick: printSheet }, "Распечатать лист учителя"), " ", h("button", { class: "btn ghost", onclick: () => TTS.stop() }, "Остановить звук"));
    wrap.append(bar);
    const myRun = runId;
    if (v) {
      const plain = v.words.map((w) => w.replace(/[[\]]/g, ""));
      wrap.append(h("p", { class: "lead" }, "Словарный диктант: " + v.words.length + " слов. Читайте слово чётко один раз, повтор — по просьбе."),
        h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "№"), h("th", null, "Слово (орфограмма выделена)"), h("th", { class: "noprint" }, ""))),
          h("tbody", null, v.words.map((w, k) => { const td = h("td"); td.innerHTML = w.replace(/\[([^\]]+)\]/g, "<mark>$1</mark>"); return h("tr", null, h("td", null, String(k + 1)), td, h("td", { class: "noprint" }, h("button", { class: "btn ghost sm", onclick: () => TTS.speak(plain[k], 0.8) }, "Озвучить"))); }))),
        h("p", { class: "note" }, "Нормы: «5» — нет ошибок, «4» — 1 ошибка, «3» — 2 ошибки, «2» — 3 и более."));
      return wrap;
    }
    const sents = sentences(strip(t.raw));
    wrap.append(h("p", { class: "lead" }, "Объём: " + countWords(strip(t.raw)) + " слов, предложений: " + sents.length + "." + (t.q ? " Четверть: " + t.q + "." : "")));
    const full = h("p", { class: "noprint" }, h("button", { class: "btn", onclick: () => TTS.speak(strip(t.raw), 0.85) }, "Прочитать весь текст"));
    wrap.append(full, h("h2", null, "Текст по предложениям"));
    const rows = sents.map((s, k) => h("li", null, h("span", { class: "snt" }, s), " ", h("button", { class: "btn ghost sm noprint", onclick: async () => { await TTS.speak(s, 0.85); await sleep(900); const ps = s.split(/(?<=,)\s+/); for (const q of ps) { await TTS.speak(q, 0.7); await sleep(1200); } } }, "Озвучить")));
    wrap.append(h("ol", { class: "tasks" }, rows));
    wrap.append(h("div", { class: "box" }, h("h2", null, "Порядок диктовки"), orderList()));
    const ms = marksOf(t.raw);
    if (ms.length) {
      wrap.append(h("h2", null, "Орфограммы в тексте"),
        h("table", { class: "norms" }, h("thead", null, h("tr", null, h("th", null, "Слово"), h("th", null, "Орфограмма"), h("th", null, "Как проверить"))),
          h("tbody", null, ms.map((m) => h("tr", null, h("td", null, m.word), h("td", null, R[m.rule].name), h("td", null, R[m.rule].tip))))));
    }
    if (t.tasks) {
      wrap.append(h("h2", null, "Грамматические задания и ответы"), h("ol", { class: "tasks" }, t.tasks.map((x) => h("li", null, h("p", null, x.q), h("p", { class: "ans ok" }, "Ответ: " + x.a)))));
    }
    wrap.append(h("h2", null, "Нормы оценки"), gradeTable());
    return wrap;
  }

  function printSheet() {
    const root = document.documentElement;
    root.classList.add("dk-print");
    const off = () => { root.classList.remove("dk-print"); window.removeEventListener("afterprint", off); };
    window.addEventListener("afterprint", off);
    window.print();
  }

  /* ---------- маршрутизация (внутри раздела, без смены адреса страницы) ---------- */
  app.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href");
    if (href === "#types") { const t = app.querySelector("#types"); if (t) t.scrollIntoView({ behavior: "smooth" }); return; }
    cur = href.replace(/^#/, "") || "/";
    route();
  });
  function route() {
    runId++;
    TTS.stop();
    const hash = cur.replace(/^\/?/, "");
    const p = hash.split("/");
    let view;
    if (!hash || hash === "types") view = home();
    else if (p[0] === "t") view = typePage(p[1]);
    else if (p[0] === "r") view = runPage(p[1], p[2]);
    else if (p[0] === "teacher") view = p[1] ? teacherPage(p[1]) : teacherHome();
    else view = notFound();
    app.innerHTML = "";
    app.append(view);
    if (!firstRoute) host.scrollIntoView({ behavior: "auto", block: "start" });
    firstRoute = false;
  }
  window.dictantyGo = (path) => { cur = path || "/"; route(); };
  route();
})();
