/* Lumen – PDF reader with a medical AI assistant. MIT License. */
(() => {
  "use strict";
  /* refuse to run inside a frame (clickjacking protection) */
  if (window.top !== window.self) {
    document.documentElement.style.display = "none";
    return;
  }

  /* the PDF engine lives in lib/; explain clearly if it did not load */
  if (typeof pdfjsLib === "undefined") {
    document.body.textContent =
      "Lumen could not load its PDF engine (lib/pdf.min.js). Make sure the lib folder was uploaded to the repository.";
    document.body.style.padding = "24px";
    return;
  }
  const $ = (s) => document.querySelector(s),
    sleep = (t) => new Promise((r) => setTimeout(r, t));
  const LS = {
    g(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v ? JSON.parse(v) : d;
      } catch (e) {
        return d;
      }
    },
    s(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    },
  };
  pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.js";

  /* ---------- providers: add one here ---------- */
  const P = {
    gemini: {
      n: "Gemini",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      m: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
      x: () => ({}),
    },
    cerebras: {
      n: "Cerebras",
      url: "https://api.cerebras.ai/v1/chat/completions",
      m: ["gpt-oss-120b", "qwen-3.8-27b"],
      x: () => ({}),
    },
    openrouter: {
      n: "OpenRouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      m: [
        "openrouter/free",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
        "google/gemma-4-31b-it:free",
      ],
      x: () => ({}),
    },
    mistral: {
      n: "Mistral",
      url: "https://api.mistral.ai/v1/chat/completions",
      m: ["mistral-small-latest"],
      x: () => ({}),
    },
    groq: {
      n: "Groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      m: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
      x: (m) => (m.includes("gpt-oss") ? { reasoning_effort: "medium" } : {}),
    },
  };
  let set = Object.assign(
      { lang: "English", model: "gemini|gemini-3.8-flash", mode: 0, remember: true },
      LS.g("pra_set", {}),
    ),
    extra = LS.g("pra_models", []);
  /* API keys: kept on this device, or for the current session only when "Remember keys" is off */
  function readKeys() {
    for (const st of [sessionStorage, localStorage]) {
      try {
        const v = JSON.parse(st.getItem("pra_keys") || "null");
        if (v && typeof v === "object") return v;
      } catch (e) {}
    }
    return {};
  }
  function saveKeys() {
    const keep = set.remember ? localStorage : sessionStorage,
      drop = set.remember ? sessionStorage : localStorage;
    try {
      drop.removeItem("pra_keys");
      keep.setItem("pra_keys", JSON.stringify(keys));
    } catch (e) {}
  }
  function cleanKey(v) {
    const k = String(v).replace(/\s+/g, "");
    if (k && !/^[\w.~+\/=-]{8,300}$/.test(k)) {
      toast("That does not look like an API key");
      return "";
    }
    return k;
  }
  let keys = readKeys();
  const save = () => LS.s("pra_set", set);
  const models = (p) => P[p].m.concat(extra.filter((x) => x.p === p).map((x) => x.id));
  function fillModels() {
    const s = $("#ms");
    s.replaceChildren();
    for (const p in P) {
      const g = document.createElement("optgroup");
      g.label = P[p].n;
      models(p).forEach((m) => g.append(new Option(m, p + "|" + m)));
      s.append(g);
    }
    s.value = set.model;
  }
  fillModels();
  $("#lg").value = set.lang;
  $("#ms").onchange = (e) => {
    set.model = e.target.value;
    save();
  };
  $("#am").onclick = () => {
    const v = prompt(
      "Provider:model id\nProviders: " + Object.keys(P).join(", ") + "\nExample: gemini:gemini-3.8-flash",
    );
    if (!v) return;
    const i = v.indexOf(":"),
      p = v.slice(0, i).trim(),
      id = v.slice(i + 1).trim();
    if (!P[p] || !/^[\w.:\/-]{1,100}$/.test(id)) return toast("Unknown provider or invalid model id");
    extra.push({ p, id });
    LS.s("pra_models", extra);
    set.model = p + "|" + id;
    save();
    fillModels();
  };

  /* ---------- AI ---------- */
  async function stream(p, model, msgs, onTok, signal, mt = 1600) {
    let r;
    try {
      r = await fetch(P[p].url, {
        method: "POST",
        signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + keys[p] },
        body: JSON.stringify(
          Object.assign({ model, messages: msgs, stream: true, max_tokens: mt }, P[p].x(model)),
        ),
      });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      throw { net: 1, msg: e.message };
    }
    if (!r.ok) throw { status: r.status, msg: await r.text().catch(() => "") };
    const rd = r.body.getReader(),
      dc = new TextDecoder();
    let buf = "",
      got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dc.decode(value, { stream: true });
      const L = buf.split("\n");
      buf = L.pop();
      for (const ln of L) {
        if (!ln.startsWith("data:")) continue;
        const d = ln.slice(5).trim();
        if (d === "[DONE]") return got;
        try {
          const t = JSON.parse(d).choices[0].delta.content;
          if (t) {
            got = 1;
            onTok(t);
          }
        } catch (e) {}
      }
    }
    return got;
  }
  function friendly(p, e) {
    const n = P[p].n,
      s = e.status;
    if (e.net)
      return (
        n +
        ": could not connect (" +
        e.msg +
        ")." +
        (p === "groq"
          ? " Groq may block your region or VPN (“Access denied”). Try another network or provider."
          : "")
      );
    if (s === 401 || s === 403) return n + ": key rejected.";
    if (s === 404) return n + ": model not available.";
    if (s === 429) return n + ": rate limit reached.";
    if (s === 402) return n + ": quota or payment required.";
    return n + ": " + (s ? "error " + s + " " : "") + (e.msg || "").slice(0, 120);
  }

  /* ---------- markdown & table preview renderer ---------- */
  function inlineMd(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/&lt;br\s*\/?&gt;/gi, "<br>")
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  }
  function isPipeRow(ln) {
    const t = ln.trim();
    if (!t.includes("|")) return false;
    return t.startsWith("|") || (t.match(/\|/g) || []).length >= 2;
  }
  function isSepRow(ln) {
    return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(ln.trim());
  }
  function tableCells(ln) {
    let s = ln.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s
      .replace(/\\\|/g, "\u0000")
      .split("|")
      .map((c) => c.replace(/\u0000/g, "|").trim());
  }
  function renderTable(rows) {
    const clean = rows.filter((r) => !isSepRow(r));
    if (!clean.length) return "";
    const parsed = clean.map(tableCells);
    const cols = Math.max(...parsed.map((r) => r.length));
    const head = parsed[0];
    let html = '<div class="mtbl" dir="auto"><table><thead><tr>';
    for (let c = 0; c < cols; c++) html += "<th>" + inlineMd(head[c] || "") + "</th>";
    html += "</tr></thead>";
    if (parsed.length > 1) {
      html += "<tbody>";
      for (let r = 1; r < parsed.length; r++) {
        html += "<tr>";
        for (let c = 0; c < cols; c++) html += "<td>" + inlineMd(parsed[r][c] || "") + "</td>";
        html += "</tr>";
      }
      html += "</tbody>";
    }
    return html + "</table></div>";
  }
  function renderMd(raw) {
    const lines = String(raw).split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t) {
        out.push('<div class="msp"></div>');
        continue;
      }
      if (isPipeRow(t)) {
        const block = [lines[i]];
        while (i + 1 < lines.length && isPipeRow(lines[i + 1])) block.push(lines[++i]);
        out.push(renderTable(block));
        continue;
      }
      if (/^([-*_]){3,}$/.test(t)) {
        out.push('<hr class="mhr" />');
        continue;
      }
      const h = t.match(/^#{1,4}\s+(.*)$/);
      if (h) {
        out.push('<div class="mh" dir="auto">' + inlineMd(h[1]) + "</div>");
        continue;
      }
      const ul = t.match(/^[-*•]\s+(.*)$/);
      if (ul) {
        out.push(
          '<div class="mli" dir="auto"><span class="mb">•</span><span>' +
            inlineMd(ul[1]) +
            "</span></div>",
        );
        continue;
      }
      const ol = t.match(/^(\d+[.)])\s+(.*)$/);
      if (ol) {
        out.push(
          '<div class="mli" dir="auto"><span class="mb">' +
            ol[1] +
            "</span><span>" +
            inlineMd(ol[2]) +
            "</span></div>",
        );
        continue;
      }
      const bq = t.match(/^>\s?(.*)$/);
      if (bq) {
        out.push('<div class="mq" dir="auto">' + inlineMd(bq[1]) + "</div>");
        continue;
      }
      out.push('<div class="mp" dir="auto">' + inlineMd(t) + "</div>");
    }
    return out.join("");
  }

  let hist = [],
    ctrl,
    cache = new Map(),
    blocked = new Set(),
    sel = "";
  const msgs = $("#msgs");
  function push(c, t) {
    const d = document.createElement("div");
    d.className = "m " + c;
    d.dir = "auto";
    d.dataset.raw = t;
    if (c === "a" && t !== "…") d.innerHTML = renderMd(t);
    else d.textContent = t;
    msgs.append(d);
    if (c === "u") msgs.scrollTop = msgs.scrollHeight;
    else d.scrollIntoView({ block: "start", behavior: "smooth" });
    return d;
  }
  function meta(b, t) {
    const s = document.createElement("small"),
      x = document.createElement("span"),
      c = document.createElement("button");
    x.textContent = t;
    c.className = "cp";
    c.title = "Copy answer";
    c.setAttribute("aria-label", "Copy answer");
    c.append($("#tpl-copy").content.cloneNode(true));
    c.onclick = () => {
      try {
        navigator.clipboard.writeText(b.dataset.raw || b.innerText);
        toast("Copied");
      } catch (e) {}
    };
    s.append(x, c);
    b.insertAdjacentElement("afterend", s);
  }
  async function run(ck) {
    ctrl && ctrl.abort();
    ctrl = new AbortController();
    const sig = ctrl.signal;
    const b = push("a", "…");
    b.classList.add("typing");
    if (ck && cache.has(ck)) {
      const t = cache.get(ck);
      b.classList.remove("typing");
      b.dataset.raw = t;
      b.innerHTML = renderMd(t);
      b.scrollIntoView({ block: "start", behavior: "smooth" });
      hist.push({ role: "assistant", content: t });
      meta(b, "cached");
      return;
    }
    const [p0, m0] = set.model.split("|");
    const active = [p0, ...Object.keys(P).filter((p) => p !== p0)].filter((p) => keys[p]);
    if (!active.length) {
      b.classList.remove("typing");
      b.textContent = "Add an API key first (Keys).";
      return openKeys();
    }
    let order = active.filter((p) => !blocked.has(p));
    if (!order.length) {
      blocked.clear();
      order = active;
    }
    const ms = [{ role: "system", content: SYS(set.lang) }, ...hist.slice(-12)];
    const errs = [];
    for (const p of order) {
      const m = p === p0 ? m0 : P[p].m[0];
      for (let t = 0; t < 2; t++) {
        let out = "",
          first = true;
        try {
          const got = await stream(
            p,
            m,
            ms,
            (k) => {
              out += k;
              b.classList.remove("typing");
              b.dataset.raw = out;
              b.innerHTML = renderMd(out);
              if (first) {
                first = false;
                b.scrollIntoView({ block: "start", behavior: "smooth" });
              }
            },
            sig,
          );
          if (!got) throw { msg: "empty answer" };
          hist.push({ role: "assistant", content: out });
          if (ck) cache.set(ck, out);
          meta(b, "via " + P[p].n + " · " + m);
          return;
        } catch (e) {
          if (e.name === "AbortError") {
            if (b.classList.contains("typing")) b.remove();
            return;
          }
          if (p === "gemini" && e.status === 503 && !t) {
            await sleep(1500);
            continue;
          }
          if (e.net) blocked.add(p);
          errs.push(friendly(p, e));
          break;
        }
      }
    }
    b.classList.remove("typing");
    b.textContent = "⚠ " + errs.join("\n");
  }
  const TERM = (l) =>
    " Keep every medical and scientific term (disease, syndrome, anatomy, physiology, drug, test, abbreviation) exactly in its original French, English, or Latin form as written in the text—never alter or transliterate those terms. Write all surrounding explanations, connectors, and everyday phrasing in simple, natural " +
    l +
    ".";
  const FMT =
    " Format cleanly with **bold** for key concepts and labels, ### for section titles when helpful, bullet points (-), numbered steps (1., 2.), arrows (→) for cause-and-effect chains, and Markdown tables when comparing items.";
  const SYS = (l) =>
    "You are a calm, pedagogical medical study assistant helping a medical student deeply understand concepts before memorizing them. Answer in " +
    l +
    "." +
    TERM(l) +
    " Explain clearly in everyday language, follow the exact order of the source text, use smooth logical transitions between ideas, and never invent facts." +
    FMT;
  const AP = {
    translate: (l) =>
      "Translate the following text into natural, fluent " +
      l +
      " so it reads smoothly and preserves the exact medical meaning, sentence order, and logical transitions between ideas—not a rigid word-for-word translation. If the selection is a single medical term or short clinical phrase, first give its accurate contextual medical translation in **bold** in " +
      l +
      ", then on a new line briefly explain in " +
      l +
      " what it refers to in this medical context and why it takes this specific meaning rather than a general everyday meaning, while keeping the original French, English, or Latin term visible. If the selection is a full sentence or passage, translate it naturally into " +
      l +
      " while keeping every original French, English, or Latin medical term intact alongside or inside the sentence. Keep drug names, doses, units, and numbers exact." +
      FMT,
    explain: (l) =>
      "Explain the following text thoroughly in simple, clear " +
      l +
      " so a medical student truly understands the concept. Start with the main idea in plain words, clarify difficult terms or nuances in their actual context, and use smooth transitions to show how one idea leads to the next. Whenever relevant, trace the logical chain of cause → mechanism → consequence. Preserve the order of the text and give enough detail to make it crystal clear without adding unrelated filler." +
      TERM(l) +
      FMT,
    define: (l) =>
      "Identify the key medical term(s) in the following text and explain them in " +
      l +
      ". Keep each term in its exact original French, English, or Latin form in **bold**, then clearly explain what it means in this specific context, how it works, and why it matters clinically or physiologically." +
      TERM(l) +
      FMT,
    summarize: (l) =>
      "Summarize the following text in " +
      l +
      " while preserving all important medical facts, mechanisms, conditions, and distinctions instead of over-compressing into vague bullets. Follow the exact order of the text and connect the points with clear, natural transitions." +
      TERM(l) +
      FMT,
    page: (l) =>
      "Turn this page into a clear, structured study explanation in " +
      l +
      " that strictly follows the original order and sections of the course page. Preserve all important medical concepts, classifications, and cause → mechanism → consequence links, using smooth transitions so the page reads like a coherent, easy-to-follow lesson." +
      TERM(l) +
      FMT,
    terms: (l) =>
      "List the key medical and scientific terms from this page in the order they appear, keeping each term in its exact original French, English, or Latin form in **bold**, followed by a clear contextual explanation in " +
      l +
      " of what it means here and its functional or clinical role." +
      TERM(l) +
      FMT,
  };
  function setQuote(t) {
    const q = $("#quote");
    q.querySelector(".qt").textContent = t.length > 300 ? t.slice(0, 300) + "…" : t;
    q.classList.remove("ex");
    q.classList.add("on");
  }
  function clearQuote() {
    const q = $("#quote");
    q.classList.remove("on", "ex");
    q.querySelector(".qt").textContent = "";
  }
  $("#quote .qt").onclick = () => $("#quote").classList.toggle("ex");
  $("#quote .qx").onclick = () => {
    clearQuote();
    sel = "";
  };
  function act(a, text) {
    text = (text || sel || "").trim();
    if (!text) return toast("Select some text first");
    if (a === "copy") {
      try {
        navigator.clipboard.writeText(text);
        toast("Copied");
      } catch (e) {}
      return;
    }
    if (a === "speak") {
      try {
        speechSynthesis.cancel();
        speechSynthesis.speak(new SpeechSynthesisUtterance(text));
      } catch (e) {
        toast("Speech not supported");
      }
      return;
    }
    if (
      text.length > 1500 &&
      !confirm("This text is long (" + text.length + " characters) and uses free quota. Send it?")
    )
      return;
    text = text.slice(0, 6000);
    $("#chat").classList.add("open");
    setQuote(text);
    push("u", a[0].toUpperCase() + a.slice(1));
    hist.push({ role: "user", content: AP[a](set.lang) + "\n\n" + text });
    hist = hist.slice(-12);
    run([a, set.lang, set.model, text].join("|"));
  }
  function ask() {
    const q = $("#qi").value.trim();
    if (!q) return;
    $("#qi").value = "";
    push("u", q);
    hist.push({ role: "user", content: q + (sel ? "\n\nContext (selected text): " + sel : "") });
    hist = hist.slice(-12);
    run(null);
  }
  $("#qs").onclick = ask;
  $("#qi").onkeydown = (e) => {
    if (e.key === "Enter") ask();
  };
  $("#qt").onclick = () => act("translate");
  $("#qe").onclick = () => act("explain");
  $("#qpg").onclick = async () => {
    if (pdf) act("page", await ptext(cur));
  };
  $("#qk").onclick = async () => {
    if (pdf) act("terms", await ptext(cur));
  };
  $("#cn").onclick = () => {
    ctrl && ctrl.abort();
    msgs.replaceChildren();
    hist = [];
    clearQuote();
    sel = "";
  };
  $("#cb").onclick = () => $("#chat").classList.toggle("open");
  $("#cx").onclick = () => $("#chat").classList.remove("open");

  /* ---------- selection toolbar ---------- */
  const tb = $("#tb");
  let st;
  tb.addEventListener("mousedown", (e) => e.preventDefault());
  tb.onclick = (e) => {
    const b = e.target.closest("button"),
      a = b && b.dataset.a;
    if (a) {
      act(a);
      tb.classList.remove("on");
    }
  };
  let drag = 0;
  function showTb() {
    if (drag || tool) return;
    const s = getSelection(),
      t = s.toString().trim();
    if (!(t && s.rangeCount && s.anchorNode && $("#pages").contains(s.anchorNode))) {
      tb.classList.remove("on");
      return;
    }
    sel = t.slice(0, 6000);
    const rs = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width > 1);
    if (!rs.length) return;
    tb.classList.add("on");
    const f = rs[0],
      l = rs[rs.length - 1],
      w = tb.offsetWidth,
      h = tb.offsetHeight,
      top0 = document.querySelector("header").offsetHeight + 6,
      vr = $("#view").getBoundingClientRect();
    let y = f.top - h - 8;
    if (y < top0) y = l.bottom + 8;
    if (y > innerHeight - h - 8) y = innerHeight - h - 8; // above the text if possible, else below it
    tb.style.left = Math.max(8, Math.min(vr.right - w - 12, f.left)) + "px";
    tb.style.top = y + "px";
  }
  addEventListener(
    "pointerdown",
    (e) => {
      if (e.target.closest && e.target.closest("#tb")) return;
      drag = 1;
      tb.classList.remove("on");
      const t = e.target.closest && e.target.closest(".textLayer");
      if (t) t.classList.add("selecting");
    },
    true,
  );
  const endDrag = () => {
    drag = 0;
    document.querySelectorAll(".textLayer.selecting").forEach((x) => x.classList.remove("selecting"));
    setTimeout(() => (tool === "hl" ? applyHL() : showTb()), 30);
  };
  addEventListener("pointerup", endDrag);
  addEventListener("pointercancel", endDrag);
  addEventListener("blur", endDrag);
  document.addEventListener("selectionchange", () => {
    clearTimeout(st);
    st = setTimeout(showTb, 400);
  });

  /* ---------- keys dialog ---------- */
  function openKeys() {
    const box = $("#kl");
    box.replaceChildren();
    for (const p in P) {
      const r = document.createElement("div");
      r.className = "kr";
      const lab = Object.assign(document.createElement("label"), { htmlFor: "k_" + p, textContent: P[p].n }),
        inp = Object.assign(document.createElement("input"), {
          type: "password",
          id: "k_" + p,
          placeholder: "API key",
          autocomplete: "off",
          spellcheck: false,
        }),
        btn = Object.assign(document.createElement("button"), { textContent: "Test" }),
        sp = document.createElement("span");
      r.append(lab, inp, btn, sp);
      inp.value = keys[p] || "";
      inp.onchange = () => {
        keys[p] = cleanKey(inp.value);
        inp.value = keys[p];
        saveKeys();
      };
      r.querySelector("button").onclick = async () => {
        keys[p] = cleanKey(inp.value);
        inp.value = keys[p];
        saveKeys();
        sp.textContent = "…";
        try {
          await stream(p, P[p].m[0], [{ role: "user", content: "Say OK" }], () => {}, null, 40);
          sp.textContent = "✓ OK";
        } catch (e) {
          sp.textContent = "✗ " + friendly(p, e);
        }
      };
      box.append(r);
    }
    $("#kd").showModal();
  }
  $("#kb").onclick = openKeys;
  $("#kc").onclick = () => $("#kd").close();
  $("#lg").onchange = (e) => {
    set.lang = e.target.value;
    save();
  };
  $("#rk").checked = set.remember;
  $("#rk").onchange = (e) => {
    set.remember = e.target.checked;
    save();
    saveKeys();
    toast(set.remember ? "Keys saved on this device" : "Keys kept for this session only");
  };
  $("#cc").onclick = () => {
    msgs.replaceChildren();
    hist = [];
    toast("Chat cleared");
  };
  $("#ca").onclick = () => {
    if (confirm("Delete keys, settings and saved pages?")) {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch (e) {}
      keys = {};
      location.reload();
    }
  };

  /* ---------- PDF reader ---------- */
  let pdf,
    scale = 1.2,
    cur = 1,
    fid = "",
    w1 = 600,
    h1 = 800,
    pgT = [],
    hits = [],
    hi = -1,
    Q = "";
  const view = $("#view"),
    pagesEl = $("#pages");
  const obs = new IntersectionObserver(
    (es) =>
      es.forEach((en) => {
        const d = en.target;
        if (en.isIntersecting) render(d);
        else if (d._r) {
          d._r = 0;
          d.replaceChildren();
        }
      }),
    { root: view, rootMargin: "1500px 0px" },
  );
  async function render(d) {
    if (d._r) return;
    const tok = (d._r = Symbol());
    const p = await pdf.getPage(+d.dataset.n),
      v = p.getViewport({ scale }),
      dpr = window.devicePixelRatio || 1;
    d.style.width = v.width + "px";
    d.style.height = v.height + "px";
    d.style.setProperty("--scale-factor", scale);
    const c = document.createElement("canvas");
    c.width = Math.floor(v.width * dpr);
    c.height = Math.floor(v.height * dpr);
    c.style.width = v.width + "px";
    c.style.height = v.height + "px";
    await p.render({
      canvasContext: c.getContext("2d"),
      viewport: v,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
    }).promise;
    if (d._r !== tok) return;
    const t = document.createElement("div");
    t.className = "textLayer";
    d.append(c, t);
    const tc = await p.getTextContent();
    if (d._r !== tok) return;
    await pdfjsLib.renderTextLayer({ textContentSource: tc, container: t, viewport: v, textDivs: [] })
      .promise;
    t.append(Object.assign(document.createElement("div"), { className: "endOfContent" }));
    hl(d);
    paint(d);
  }
  function hl(d) {
    d.querySelectorAll(".textLayer span").forEach((s) =>
      s.classList.toggle("hit", !!Q && s.textContent.toLowerCase().includes(Q)),
    );
  }
  function build(start) {
    obs.disconnect();
    pagesEl.replaceChildren();
    for (let i = 1; i <= pdf.numPages; i++) {
      const d = document.createElement("div");
      d.className = "page";
      d.dataset.n = i;
      d.style.width = w1 * scale + "px";
      d.style.height = h1 * scale + "px";
      pagesEl.append(d);
      obs.observe(d);
    }
    $("#np").textContent = "of " + pdf.numPages;
    $("#pg").max = pdf.numPages;
    requestAnimationFrame(() => go(start, 1));
  }
  function go(n, i) {
    n = Math.max(1, Math.min(pdf ? pdf.numPages : 1, n | 0));
    const d = pagesEl.children[n - 1];
    if (d)
      view.scrollTo({
        top: d.offsetTop - 8,
        behavior: i || matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth",
      });
  }
  async function ptext(i) {
    const p = await pdf.getPage(i),
      t = await p.getTextContent();
    return t.items.map((x) => x.str).join(" ");
  }
  const MAX_PDF_BYTES = 200 * 1024 * 1024;
  const hasPdfHeader = (b) => new TextDecoder("latin1").decode(b.subarray(0, 1024)).includes("%PDF-");
  async function openFile(f) {
    if (!f || !/pdf$/i.test(f.type || f.name)) return toast("Please choose a PDF file");
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      if (f.size > MAX_PDF_BYTES || !hasPdfHeader(buf)) return toast("This does not look like a valid PDF");
      pdf = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false, enableXfa: false, verbosity: 0 })
        .promise;
    } catch (e) {
      return toast("Cannot open PDF: " + e.message);
    }
    fid = f.name + "|" + f.size;
    $("#fn").textContent = f.name.replace(/\.pdf$/i, "");
    A = ANN[fid] || (ANN[fid] = { h: [], d: [] });
    pgT = [];
    hits = [];
    Q = "";
    $("#empty").style.display = "none";
    const p1 = await pdf.getPage(1),
      v = p1.getViewport({ scale: 1 });
    w1 = v.width;
    h1 = v.height;
    scale = Math.max(0.5, Math.min(1.6, (view.clientWidth - 24) / w1));
    build(LS.g("pra_pg", {})[fid] || 1);
  }
  $("#open").onclick = $("#open2").onclick = () => $("#f").click();
  $("#f").onchange = (e) => openFile(e.target.files[0]);
  addEventListener("dragover", (e) => {
    e.preventDefault();
    document.body.classList.add("dragging");
  });
  addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) document.body.classList.remove("dragging");
  });
  addEventListener("drop", (e) => {
    e.preventDefault();
    document.body.classList.remove("dragging");
    openFile(e.dataTransfer.files[0]);
  });
  let raf;
  view.addEventListener("scroll", () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (!pdf) return;
      const y = view.scrollTop + view.clientHeight / 3,
        ch = pagesEl.children;
      let n = 1;
      for (let i = 0; i < ch.length; i++) {
        if (ch[i].offsetTop <= y) n = i + 1;
        else break;
      }
      $("#prog").style.transform = "scaleX(" + n / pdf.numPages + ")";
      if (n !== cur) {
        cur = n;
        $("#pg").value = n;
        const o = LS.g("pra_pg", {});
        o[fid] = n;
        LS.s("pra_pg", o);
      }
    });
  });
  $("#pg").onchange = (e) => go(+e.target.value);
  function zoom(d) {
    if (!pdf) return;
    scale = Math.min(4, Math.max(0.4, scale + d));
    build(cur);
  }
  $("#zi").onclick = () => zoom(0.15);
  $("#zo").onclick = () => zoom(-0.15);
  const MODES = ["Light", "Dark", "Sepia"];
  function mode() {
    document.body.className = ["", "mode-dark", "mode-sepia"][set.mode];
    $("#md").textContent = MODES[set.mode];
  }
  $("#md").onclick = () => {
    set.mode = (set.mode + 1) % 3;
    save();
    mode();
  };
  mode();
  async function find() {
    Q = $("#q").value.trim().toLowerCase();
    hits = [];
    hi = -1;
    [...pagesEl.children].forEach((d) => d._r && hl(d));
    $("#sc").textContent = "";
    if (!pdf || !Q) return;
    $("#sc").textContent = "…";
    for (let i = 1; i <= pdf.numPages; i++) {
      if (pgT[i] == null) pgT[i] = await ptext(i);
      if (pgT[i].toLowerCase().includes(Q)) hits.push(i);
    }
    [...pagesEl.children].forEach((d) => d._r && hl(d));
    $("#sc").textContent = hits.length ? hits.length + " pages" : "No match";
    nav(1);
  }
  function nav(d) {
    if (!hits.length) return;
    hi = (hi + d + hits.length) % hits.length;
    go(hits[hi]);
    $("#sc").textContent = hi + 1 + "/" + hits.length;
  }
  $("#q").onkeydown = (e) => {
    if (e.key !== "Enter") return;
    if (hits.length && $("#q").value.trim().toLowerCase() === Q) nav(e.shiftKey ? -1 : 1);
    else find();
  };
  $("#qn0").onclick = () => nav(1);
  $("#qp0").onclick = () => nav(-1);

  /* ---------- misc ---------- */
  let tt;
  function toast(m) {
    const t = $("#toast");
    t.textContent = m;
    t.style.display = "block";
    clearTimeout(tt);
    tt = setTimeout(() => (t.style.display = "none"), 2500);
  }
  addEventListener("keydown", (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === "/") {
      e.preventDefault();
      $("#q").focus();
    } else if (k === "t") act("translate");
    else if (k === "e") act("explain");
    else if (k === "ArrowRight") go(cur + 1);
    else if (k === "ArrowLeft") go(cur - 1);
    else if (k === "+" || k === "=") zoom(0.15);
    else if (k === "-") zoom(-0.15);
    else if (k === "?")
      alert("/  search\nt  translate selection\ne  explain selection\n← →  previous / next page\n+ −  zoom");
  });
  /* ---------- adjustable chat: width + text size ---------- */
  const root = document.documentElement,
    rs = $("#rs");
  const setCW = (w) => {
    w = Math.round(Math.max(300, Math.min(innerWidth * 0.7, w)));
    root.style.setProperty("--cw", w + "px");
    LS.s("pra_cw", w);
  };
  const setCF = (f) => {
    f = Math.max(14, Math.min(28, f));
    root.style.setProperty("--cf", f + "px");
    LS.s("pra_cf", f);
  };
  setCW(LS.g("pra_cw", 520));
  setCF(LS.g("pra_cf", 18));
  rs.onpointerdown = (e) => {
    rs.setPointerCapture(e.pointerId);
    document.body.classList.add("rsz");
  };
  rs.onpointermove = (e) => {
    if (rs.hasPointerCapture(e.pointerId)) setCW(innerWidth - e.clientX);
  };
  rs.onpointerup = () => document.body.classList.remove("rsz");
  rs.ondblclick = () => setCW(520);
  rs.onkeydown = (e) => {
    const w = $("#chat").offsetWidth;
    if (e.key === "ArrowLeft") {
      setCW(w + 24);
      e.preventDefault();
    } else if (e.key === "ArrowRight") {
      setCW(w - 24);
      e.preventDefault();
    }
  };
  $("#fm").onclick = () => setCF(LS.g("pra_cf", 18) - 1);
  $("#fp").onclick = () => setCF(LS.g("pra_cf", 18) + 1);
  /* ---------- annotations: highlight, draw, erase ---------- */
  const ANN = LS.g("pra_ann", {}),
    PAL = { hl: "#ffd60a", dr: "#ff375f" },
    NS = "http://www.w3.org/2000/svg";
  let A = { h: [], d: [] },
    tool = "",
    ds = null;
  const saveA = () => LS.s("pra_ann", ANN);
  function paint(d) {
    d.querySelectorAll(".hl,svg.dr").forEach((x) => x.remove());
    const n = +d.dataset.n,
      h = document.createElement("div");
    h.className = "hl";
    A.h.forEach((a, i) => {
      if (a.p === n)
        a.r.forEach((r) => {
          const e = document.createElement("div");
          e.dataset.k = "h";
          e.dataset.i = i;
          e.style.cssText =
            "left:" +
            r[0] * 100 +
            "%;top:" +
            r[1] * 100 +
            "%;width:" +
            r[2] * 100 +
            "%;height:" +
            r[3] * 100 +
            "%;background:" +
            a.c;
          h.append(e);
        });
    });
    const v = document.createElementNS(NS, "svg");
    v.setAttribute("class", "dr");
    v.setAttribute("viewBox", "0 0 1000 1000");
    v.setAttribute("preserveAspectRatio", "none");
    v.dataset.n = n;
    A.d.forEach((a, i) => {
      if (a.p !== n) return;
      const pts = a.t.map((q) => q.join(",")).join(" ");
      for (const ht of [1, 0]) {
        const l = document.createElementNS(NS, "polyline");
        l.setAttribute("points", pts);
        l.dataset.k = "d";
        l.dataset.i = i;
        l.setAttribute("class", ht ? "ht" : "ln");
        if (!ht) l.setAttribute("stroke", a.c);
        v.append(l);
      }
    });
    d.append(h, v);
  }
  function applyHL() {
    const s = getSelection();
    if (s.isCollapsed || !s.rangeCount) return;
    const seen = new Set(),
      rects = [...s.getRangeAt(0).getClientRects()].filter((q) => {
        const k = Math.round(q.left) + "," + Math.round(q.top) + "," + Math.round(q.width);
        if (seen.has(k)) return 0;
        seen.add(k);
        return 1;
      }),
      hit = [];
    for (const d of pagesEl.children) {
      if (!d._r) continue;
      const pr = d.getBoundingClientRect(),
        r = [];
      for (const q of rects) {
        const cx = q.left + q.width / 2,
          cy = q.top + q.height / 2;
        if (
          q.width < 2 ||
          q.height > pr.height * 0.15 ||
          cx < pr.left ||
          cx > pr.right ||
          cy < pr.top ||
          cy > pr.bottom
        )
          continue;
        r.push([
          (q.left - pr.left) / pr.width,
          (q.top - pr.top) / pr.height,
          q.width / pr.width,
          q.height / pr.height,
        ]);
      }
      if (r.length) {
        A.h.push({ p: +d.dataset.n, c: PAL.hl, r });
        hit.push(d);
      }
    }
    s.removeAllRanges();
    saveA();
    hit.forEach(paint);
  }
  function dots() {
    document.querySelectorAll(".dot").forEach((b) => b.classList.toggle("sel", b.dataset.c === PAL[tool]));
  }
  function setTool(t) {
    tool = tool === t ? "" : t;
    document.body.dataset.tool = tool;
    document.querySelectorAll(".tool").forEach((b) => b.classList.toggle("on", b.dataset.t === tool));
    dots();
    tb.classList.remove("on");
  }
  document.querySelectorAll(".tool").forEach((b) => (b.onclick = () => setTool(b.dataset.t)));
  document.querySelectorAll(".dot").forEach((b) => b.style.setProperty("--c", b.dataset.c));
  document.querySelectorAll(".dot").forEach(
    (b) =>
      (b.onclick = () => {
        if (PAL[tool]) {
          PAL[tool] = b.dataset.c;
          dots();
        }
      }),
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && tool) setTool(tool);
  });
  pagesEl.addEventListener("pointerdown", (e) => {
    const v = e.target.closest && e.target.closest("svg.dr");
    if (tool !== "dr" || !v) return;
    e.preventDefault();
    v.setPointerCapture(e.pointerId);
    const l = document.createElementNS(NS, "polyline");
    l.setAttribute("class", "ln");
    l.setAttribute("stroke", PAL.dr);
    v.append(l);
    ds = { v, l, pts: [] };
    addPt(e);
  });
  function addPt(e) {
    const r = ds.v.getBoundingClientRect(),
      p = [
        Math.round(((e.clientX - r.left) / r.width) * 1000),
        Math.round(((e.clientY - r.top) / r.height) * 1000),
      ],
      L = ds.pts[ds.pts.length - 1];
    if (L && L[0] === p[0] && L[1] === p[1]) return;
    ds.pts.push(p);
    ds.l.setAttribute("points", ds.pts.map((q) => q.join(",")).join(" "));
  }
  pagesEl.addEventListener("pointermove", (e) => {
    if (ds) addPt(e);
  });
  pagesEl.addEventListener("pointerup", () => {
    if (!ds) return;
    const { v, pts } = ds;
    ds = null;
    if (pts.length > 1) {
      A.d.push({ p: +v.dataset.n, c: PAL.dr, t: pts });
      saveA();
    }
    paint(v.parentNode);
  });
  pagesEl.addEventListener("click", (e) => {
    if (tool !== "er") return;
    const t = e.target.closest && e.target.closest("[data-k]");
    if (!t) return;
    (t.dataset.k === "h" ? A.h : A.d).splice(+t.dataset.i, 1);
    saveA();
    [...pagesEl.children].forEach((d) => d._r && paint(d));
  });
  /* search box that expands */
  const sr = $(".srch");
  $("#sb").onclick = () => {
    sr.classList.add("open");
    $("#q").focus();
  };
  $("#q").addEventListener("focus", () => sr.classList.add("open"));
  $("#q").addEventListener("blur", () => {
    if (!$("#q").value.trim()) sr.classList.remove("open");
  });
  try {
    if ("serviceWorker" in navigator && /^https?:/.test(location.protocol))
      navigator.serviceWorker.register("sw.js").catch(() => {});
  } catch (e) {}
})();