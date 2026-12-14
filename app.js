/* Budget: app.
   Screens: sign in, setup, join, Home (bars), History, Charts, Settings, statement import.
   Data lives in the "budget" schema of the Supabase project; see config.js. */
(() => {
  'use strict';

  const CFG = window.BUDGET_CONFIG;
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    db: { schema: 'budget' },
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const main = document.getElementById('main');
  const nav = document.getElementById('nav');
  const side = document.getElementById('side');
  const sideFoot = document.getElementById('side-foot');
  const toastEl = document.getElementById('toast');
  const dlg = document.getElementById('dlg');

  const STARTERS = [
    { name: 'Groceries', kind: 'shared', amount: 450 },
    { name: 'Gas', kind: 'shared', amount: 180 },
    { name: 'Date night', kind: 'shared', amount: 50 },
    { name: 'Personal', kind: 'separate', amount: 125 },
    { name: 'Giving', kind: 'separate', amount: 500 },
  ];

  // Categorical chart colours, fixed order (validated palette), light / dark.
  const SERIES = {
    light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  };
  const darkMq = window.matchMedia('(prefers-color-scheme: dark)');

  const EMPTY = () => ({ user: null, member: null, household: null, members: [], categories: [], allowances: [], balances: [], purchases: [] });
  let S = EMPTY();
  const UI = {
    view: localStorage.getItem('budget-view') === 'household' ? 'household' : 'mine',
    historyMonth: null, historyCat: '', chartsMonth: null,
    importData: null,
  };

  /* ---------- Helpers ---------- */

  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const num = v => Number(v) || 0;
  const round2 = v => Math.round(v * 100) / 100;

  const money = (n, { sign = false } = {}) => {
    const v = round2(num(n));
    const s = new Intl.NumberFormat('en-US', {
      style: 'currency', currency: 'USD',
      minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2,
    }).format(Math.abs(v));
    return v < 0 ? `−${s}` : sign && v > 0 ? `+${s}` : s;
  };

  const pad = n => String(n).padStart(2, '0');
  const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthOf = iso => `${iso.slice(0, 7)}-01`;
  const thisMonth = () => monthOf(todayIso());
  const addMonths = (m, k) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1); return todayIso(d).slice(0, 8) + '01'; };
  const dateFromIso = iso => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const monthLabel = m => dateFromIso(m).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const monthName = m => dateFromIso(m).toLocaleDateString('en-US', { month: 'long' });
  const dayLabel = iso => dateFromIso(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  let uidN = 0;
  const nextId = p => `${p}-${++uidN}`;

  // Build DOM without innerHTML, so names people type are never treated as markup.
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k === 'value' && (tag === 'input' || tag === 'select' || tag === 'textarea')) el.value = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }

  const SVGNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs = {}, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const ICONS = {
    home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
    history: 'M5 6h14M5 12h14M5 18h9',
    charts: 'M5 20V10M12 20V4M19 20v-7',
    settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    plus: 'M12 5v14M5 12h14',
    x: 'M6 6l12 12M18 6L6 18',
    left: 'M15 6l-6 6 6 6',
    right: 'M9 6l6 6-6 6',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    file: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6',
    people: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3 2.7-5 6-5s6 2 6 5M16 11a2.5 2.5 0 100-5M17 14.5c2.4.4 4 2 4 5.5',
    person: 'M12 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20c0-3.6 3.1-6 7-6s7 2.4 7 6',
  };
  const icon = name => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'ic' }, s('path', { d: ICONS[name] }));

  function show(...nodes) {
    main.replaceChildren(...nodes);
    const h1 = main.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }

  function setShell(on) {
    nav.hidden = !on;
    side.hidden = !on;
    document.body.classList.toggle('has-shell', on);
    if (on && S.member) sideFoot.replaceChildren(h('p', {}, S.household ? S.household.name : ''), h('p', {}, `Signed in as ${S.member.display_name}`));
  }

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3200);
  }

  function friendly(err) {
    const m = (err && (err.message || err.error_description || err.details)) || String(err || '');
    if (/invalid login credentials/i.test(m)) return "That email and password don't match. Try again.";
    if (/email not confirmed/i.test(m)) return 'This email address hasn’t been confirmed yet.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
    if (/categories_household_id_name_key|duplicate key.*categor/i.test(m)) return 'There’s already a category with that name.';
    if (/duplicate key|unique/i.test(m)) return 'That would create a duplicate. Check for one with the same name.';
    if (/JWT|not authorized|permission denied/i.test(m)) return 'You don’t have permission to do that. Try signing out and back in.';
    return m || 'Something went wrong. Try again.';
  }

  function parseAmount(text) {
    const t = String(text).replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
    return round2(parseFloat(t));
  }

  const isMe = mid => S.member && mid === S.member.id;
  const memberName = mid => (S.members.find(m => m.id === mid) || {}).display_name || 'Someone';
  const catById = id => S.categories.find(c => c.id === id);
  const activeCats = () => S.categories.filter(c => !c.archived).sort((a, b) => a.sort_order - b.sort_order);
  const multi = () => S.members.length > 1;

  // Monthly amount in force for an envelope in a given month.
  function allowanceFor(catId, memberId, month) {
    let best = null;
    for (const a of S.allowances) {
      if (a.category_id !== catId || (a.member_id || null) !== (memberId || null) || a.effective_from > month) continue;
      if (!best || a.effective_from > best.effective_from) best = a;
    }
    return best ? num(best.amount) : null;
  }
  const scheduledChange = (catId, memberId) => S.allowances
    .filter(a => a.category_id === catId && (a.member_id || null) === (memberId || null) && a.effective_from > thisMonth())
    .sort((a, b) => (a.effective_from < b.effective_from ? -1 : 1))[0] || null;

  const ZERO = { allowance: 0, spent: 0, reserves_start: 0, reserves_end: 0, allowance_left: 0, reserves_left: 0, shortfall: 0 };
  function balance(catId, memberId, month) {
    return S.balances.find(b => b.category_id === catId && (b.member_id || null) === (memberId || null) && b.month === month) || ZERO;
  }

  // The bars a view shows: shared categories once, separate ones per person.
  function envelopes(view, month) {
    const out = [];
    for (const cat of activeCats()) {
      if (cat.kind === 'shared') out.push({ cat, memberId: null, b: balance(cat.id, null, month) });
      else {
        const people = view === 'household' ? S.members : [S.member];
        for (const m of people) out.push({ cat, memberId: m.id, b: balance(cat.id, m.id, month) });
      }
    }
    return out;
  }

  const catColor = cat => {
    const all = [...S.categories].sort((a, b) => a.sort_order - b.sort_order || (a.created_at < b.created_at ? -1 : 1));
    const i = all.findIndex(c => c.id === cat.id);
    const pal = darkMq.matches ? SERIES.dark : SERIES.light;
    return i >= 0 && i < pal.length ? pal[i] : null;
  };

  /* ---------- Data ---------- */

  async function loadData() {
    const [members, households, categories, allowances, purchases, balances] = (await Promise.all([
      sb.from('members').select('id, household_id, user_id, display_name, role').order('created_at'),
      sb.from('households').select('id, name').eq('id', S.member.household_id),
      sb.from('categories').select('id, name, kind, sort_order, archived, created_at').order('sort_order'),
      sb.from('allowances').select('id, category_id, member_id, amount, effective_from').order('effective_from'),
      sb.from('purchases').select('id, category_id, member_id, amount, purchased_on, note, source, status, external_id, created_at')
        .order('purchased_on', { ascending: false }).order('created_at', { ascending: false }).limit(10000),
      sb.rpc('get_balances', { p_through: todayIso() }),
    ])).map(ok);
    Object.assign(S, { members, household: households[0] || null, categories, allowances, purchases, balances: balances || [] });
  }

  async function refresh() { await loadData(); route(); }

  async function load() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { setShell(false); return renderSignIn(); }
    S.user = session.user;
    const mine = ok(await sb.from('members').select('id, household_id, user_id, display_name, role').eq('user_id', S.user.id));
    S.member = mine[0] || null;
    const pendingJoin = sessionStorage.getItem('budget-join');
    if (!S.member) {
      setShell(false);
      return pendingJoin ? renderJoin(pendingJoin) : renderSetup();
    }
    if (pendingJoin) { sessionStorage.removeItem('budget-join'); toast('You’re already in a household.'); }
    await loadData();
    if (!activeCats().length && !S.categories.length) { setShell(false); return renderSetup(); }
    setShell(true);
    if (missingAmounts().length && !sessionStorage.getItem('budget-amounts-later')) return renderYourAmounts();
    route();
  }

  // Separate categories you don't have an amount for yet (for example, just after joining).
  const missingAmounts = () => activeCats().filter(c => c.kind === 'separate' && !S.allowances.some(a => a.category_id === c.id && a.member_id === S.member.id));

  /* ---------- Routing ---------- */

  const ROUTES = { '': renderHome, history: renderHistory, charts: renderCharts, settings: renderSettings, import: renderImport };

  function route() {
    const key = (location.hash.match(/^#\/?([a-z]*)/) || [])[1] || '';
    const fn = ROUTES[key] || renderHome;
    for (const a of document.querySelectorAll('a[data-nav]')) {
      const target = key === 'import' && a.closest('.tabbar') ? 'history' : key;
      if (a.dataset.nav === target) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    fn();
  }
  window.addEventListener('hashchange', () => { if (S.member && S.categories.length) route(); });

  function captureJoinLink() {
    const m = location.hash.match(/join=([A-Za-z0-9]+)/);
    if (m) {
      sessionStorage.setItem('budget-join', m[1]);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  /* ---------- Sign in ---------- */

  function renderSignIn() {
    const emailId = nextId('email'), pwId = nextId('pw'), errId = nextId('err');
    const err = h('p', { class: 'error', id: errId, role: 'alert' });
    const email = h('input', { type: 'email', id: emailId, name: 'email', autocomplete: 'username', required: true, 'aria-describedby': errId });
    const pw = h('input', { type: 'password', id: pwId, name: 'password', autocomplete: 'current-password', required: true, 'aria-describedby': errId });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in');
    const joining = sessionStorage.getItem('budget-join');

    const form = h('form', { class: 'card stack', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.textContent = '';
      email.removeAttribute('aria-invalid'); pw.removeAttribute('aria-invalid');
      if (!email.value.trim() || !pw.value) {
        const bad = email.value.trim() ? pw : email;
        err.textContent = 'Enter your email and password.';
        bad.setAttribute('aria-invalid', 'true'); bad.focus();
        return;
      }
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        ok(await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value }));
        await load();
      } catch (ex) {
        err.textContent = friendly(ex);
        btn.disabled = false; btn.textContent = 'Sign in';
        pw.focus();
      }
    } },
      h('div', { class: 'field' }, h('label', { for: emailId }, 'Email'), email),
      h('div', { class: 'field' }, h('label', { for: pwId }, 'Password'), pw),
      err, btn);

    show(h('div', { class: 'signin stack-lg' },
      h('div', { class: 'stack' },
        h('div', { class: 'brand-row' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 40, height: 40 }), h('h1', {}, 'Budget')),
        joining ? h('p', { class: 'notice' }, 'You’ve been invited to a household. Sign in to join it.')
          : h('p', { class: 'muted' }, 'Sign in with your House Menu account.')),
      form));
  }

  /* ---------- Setup: household and starting categories ---------- */

  async function suggestedName() {
    try {
      const { data } = await sb.schema('public').from('members').select('name').eq('user_id', S.user.id).maybeSingle();
      if (data && data.name) return data.name;
    } catch (_) { /* fall back below */ }
    const local = (S.user.email || '').split('@')[0].split(/[._\d-]/)[0];
    return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
  }

  function amountField(id, value, label = 'Per month') {
    const input = h('input', { type: 'text', id, value: value === '' || value == null ? '' : String(value), inputmode: 'decimal', autocomplete: 'off' });
    return { input, el: h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'money-input' }, h('span', { 'aria-hidden': 'true' }, '$'), input)) };
  }

  function errorSummary(box, problems) {
    box.replaceChildren(h('p', {}, problems.length === 1 ? 'One thing to fix:' : `${problems.length} things to fix:`),
      h('ul', {}, problems.map(p => h('li', {}, p.msg))));
    problems[0].el.focus();
  }

  async function renderSetup() {
    const needsHousehold = !S.member;
    const name = needsHousehold ? await suggestedName() : S.member.display_name;
    const hhId = nextId('hh'), nmId = nextId('nm');
    const err = h('div', { class: 'error', role: 'alert' });
    const hhInput = h('input', { type: 'text', id: hhId, value: 'Our household', autocomplete: 'off', maxlength: 60 });
    const nmInput = h('input', { type: 'text', id: nmId, value: name, autocomplete: 'given-name', maxlength: 40 });
    const list = h('ul', { class: 'cat-rows', 'aria-label': 'Starting categories' });
    const rows = [];

    function addRow(c = { name: '', kind: 'shared', amount: '' }, focus = false) {
      const n = nextId('cat');
      const nameIn = h('input', { type: 'text', id: `${n}-name`, value: c.name, maxlength: 40, autocomplete: 'off' });
      const amt = amountField(`${n}-amt`, c.amount);
      const kindName = `${n}-kind`;
      const radio = (value, label) => h('label', {}, h('input', { type: 'radio', name: kindName, value, checked: c.kind === value }), h('span', {}, label));
      const li = h('li', { class: 'cat-row' });
      const row = { nameIn, amtIn: amt.input, kind: () => (li.querySelector(`input[name="${kindName}"]:checked`) || {}).value || 'shared' };
      const remove = h('button', { class: 'icon-btn c-remove', type: 'button', 'aria-label': `Remove ${c.name || 'this category'}`, onclick: () => {
        if (rows.length === 1) { toast('Keep at least one category.'); return; }
        rows.splice(rows.indexOf(row), 1); li.remove(); addBtn.focus();
      } }, icon('x'));
      li.append(
        h('div', { class: 'field c-name' }, h('label', { for: nameIn.id }, 'Category'), nameIn),
        h('div', { class: 'c-amount' }, amt.el),
        remove,
        h('fieldset', { class: 'c-kind' }, h('legend', { class: 'vh' }, 'Who it’s for'), h('div', { class: 'seg' }, radio('shared', 'Shared'), radio('separate', 'Separate'))));
      nameIn.addEventListener('input', () => remove.setAttribute('aria-label', `Remove ${nameIn.value.trim() || 'this category'}`));
      rows.push(row); list.append(li);
      if (focus) nameIn.focus();
    }

    STARTERS.forEach(c => addRow(c));
    const addBtn = h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => addRow(undefined, true) }, '+ Add a category');
    const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create my budget');

    const form = h('form', { class: 'stack-lg narrow', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.replaceChildren();
      for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      const problems = [];
      const flag = (el, msg) => { el.setAttribute('aria-invalid', 'true'); problems.push({ el, msg }); };
      if (needsHousehold) {
        if (!hhInput.value.trim()) flag(hhInput, 'Give your household a name.');
        if (!nmInput.value.trim()) flag(nmInput, 'Enter your name.');
      }
      const seen = new Set();
      const cats = rows.map((r, i) => {
        const nm = r.nameIn.value.trim();
        const amt = parseAmount(r.amtIn.value);
        if (!nm) flag(r.nameIn, `Category ${i + 1} needs a name.`);
        else if (seen.has(nm.toLowerCase())) flag(r.nameIn, `There are two categories called “${nm}”.`);
        seen.add(nm.toLowerCase());
        if (Number.isNaN(amt)) flag(r.amtIn, `Enter a dollar amount for ${nm || `category ${i + 1}`}, like 125 or 125.50.`);
        return { name: nm, kind: r.kind(), amount: amt, sort_order: i + 1 };
      });
      if (problems.length) return errorSummary(err, problems);
      submit.disabled = true; submit.textContent = 'Creating your budget…';
      try {
        await createBudget(needsHousehold ? hhInput.value.trim() : null, needsHousehold ? nmInput.value.trim() : null, cats);
        toast('Budget created');
        await load();
      } catch (ex) {
        err.replaceChildren(h('p', {}, friendly(ex)));
        submit.disabled = false; submit.textContent = 'Create my budget';
      }
    } },
      h('div', { class: 'stack' },
        h('p', { class: 'eyebrow' }, 'Welcome'),
        h('h1', {}, 'Set up your budget'),
        h('p', { class: 'muted' }, 'Here are your starting categories. You can change any of them later in Settings.')),
      needsHousehold && h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', { for: nmId }, 'Your name'), nmInput),
        h('div', { class: 'field' }, h('label', { for: hhId }, 'Household name'), hhInput,
          h('p', { class: 'hint' }, 'People you invite later join this household.'))),
      h('section', { class: 'stack', 'aria-labelledby': 'cats-h' },
        h('h2', { id: 'cats-h' }, 'Categories'),
        h('p', { class: 'hint' }, 'Shared: one budget for the whole household. Separate: each person has their own amount. Yours is the one you enter here.'),
        list, addBtn),
      err, submit);
    show(form);
  }

  async function createBudget(householdName, displayName, cats) {
    if (!S.member) {
      ok(await sb.rpc('create_household', { p_household_name: householdName, p_display_name: displayName }));
      S.member = ok(await sb.from('members').select('id, household_id, user_id, display_name, role').eq('user_id', S.user.id))[0];
    }
    const hid = S.member.household_id;
    const inserted = ok(await sb.from('categories')
      .insert(cats.map(c => ({ household_id: hid, name: c.name, kind: c.kind, sort_order: c.sort_order })))
      .select('id, name, kind'));
    const byName = new Map(cats.map(c => [c.name, c]));
    try {
      ok(await sb.from('allowances').insert(inserted.map(c => ({
        household_id: hid, category_id: c.id, member_id: c.kind === 'separate' ? S.member.id : null,
        amount: byName.get(c.name).amount, effective_from: thisMonth(),
      }))));
    } catch (ex) {
      await sb.from('categories').delete().in('id', inserted.map(c => c.id));
      throw ex;
    }
  }

  /* ---------- Joining a household ---------- */

  async function renderJoin(code) {
    const nmId = nextId('nm');
    const nm = h('input', { type: 'text', id: nmId, value: await suggestedName(), autocomplete: 'given-name', maxlength: 40 });
    const err = h('p', { class: 'error', role: 'alert' });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Join household');
    show(h('form', { class: 'signin stack-lg', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.textContent = '';
      if (!nm.value.trim()) { err.textContent = 'Enter your name.'; nm.setAttribute('aria-invalid', 'true'); nm.focus(); return; }
      btn.disabled = true; btn.textContent = 'Joining…';
      try {
        ok(await sb.rpc('accept_invite', { p_code: code, p_display_name: nm.value.trim() }));
        sessionStorage.removeItem('budget-join');
        toast('You joined the household');
        await load();
      } catch (ex) {
        err.textContent = friendly(ex);
        btn.disabled = false; btn.textContent = 'Join household';
      }
    } },
      h('div', { class: 'stack' },
        h('p', { class: 'eyebrow' }, 'Invitation'),
        h('h1', {}, 'Join a household'),
        h('p', { class: 'muted' }, 'You’ll share its shared categories, like groceries, and keep your own amounts for separate ones.')),
      h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', { for: nmId }, 'Your name'), nm),
        err, btn),
      h('button', { class: 'btn-link', type: 'button', onclick: () => { sessionStorage.removeItem('budget-join'); load(); } }, 'Not now')));
  }

  function renderYourAmounts() {
    setShell(false);
    const cats = missingAmounts();
    const err = h('div', { class: 'error', role: 'alert' });
    const fields = cats.map(c => ({ c, f: amountField(nextId('amt'), '', c.name) }));
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save my amounts');
    show(h('form', { class: 'stack-lg', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      const problems = [];
      for (const { c, f } of fields) {
        f.input.removeAttribute('aria-invalid');
        if (Number.isNaN(parseAmount(f.input.value))) { f.input.setAttribute('aria-invalid', 'true'); problems.push({ el: f.input, msg: `Enter a monthly amount for ${c.name}.` }); }
      }
      if (problems.length) return errorSummary(err, problems);
      btn.disabled = true;
      try {
        ok(await sb.from('allowances').upsert(fields.map(({ c, f }) => ({
          household_id: S.member.household_id, category_id: c.id, member_id: S.member.id,
          amount: parseAmount(f.input.value), effective_from: thisMonth(),
        })), { onConflict: 'category_id,member_id,effective_from' }));
        toast('Amounts saved');
        await load();
      } catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); btn.disabled = false; }
    } },
      h('div', { class: 'stack' },
        h('p', { class: 'eyebrow' }, S.household ? S.household.name : 'Your budget'),
        h('h1', {}, 'Set your amounts'),
        h('p', { class: 'muted' }, 'These categories are separate: each person has their own monthly amount. Only the totals are visible to others in the household.')),
      h('div', { class: 'card stack' }, fields.map(x => x.f.el)),
      err, btn,
      h('button', { class: 'btn-link', type: 'button', onclick: () => { sessionStorage.setItem('budget-amounts-later', '1'); setShell(true); route(); } }, 'Do this later')));
  }

  /* ---------- Bars ---------- */

  const BAR_MODES = ['monthly', 'reserves', 'both'];
  UI.barMode = BAR_MODES.includes(localStorage.getItem('budget-barmode')) ? localStorage.getItem('budget-barmode') : 'monthly';
  const reservesNow = b => round2(num(b.reserves_left) - num(b.shortfall));

  const kindBadge = kind => h('span', { class: `badge badge-${kind}` }, icon(kind === 'shared' ? 'people' : 'person'), kind === 'shared' ? 'Shared' : 'Separate');

  // "Both": allowance and reserves in one bar.
  function statusText(b) {
    const alw = num(b.allowance_left), res = num(b.reserves_left), short = num(b.shortfall);
    if (short > 0 && alw > 0) return `${money(alw)} left this month · ${money(short)} to repay`;
    if (short > 0) return `Allowance used · ${money(short)} short`;
    if (alw === 0 && res > 0) return `Allowance used · ${money(res)} left in reserves`;
    if (alw === 0 && num(b.allowance) > 0) return 'Allowance used';
    if (res > 0) return `${money(alw)} left this month · ${money(res)} in reserves`;
    return `${money(alw)} left this month`;
  }
  function bar(b) {
    const alw = num(b.allowance_left), res = num(b.reserves_left), short = num(b.shortfall);
    const scale = num(b.allowance) + Math.abs(num(b.reserves_start));
    const pct = v => `${scale > 0 ? Math.min(100, (v / scale) * 100) : 0}%`;
    return h('div', { class: 'bar', 'aria-hidden': 'true' },
      res > 0 && h('i', { class: 'b-res', style: { width: pct(res) } }),
      short > 0 && h('i', { class: 'b-short', style: { width: pct(short) } }),
      alw > 0 && h('i', { class: 'b-alw', style: { width: pct(alw) } }));
  }

  // "Monthly": only this month's allowance. Every bar is full length = that category's monthly amount.
  function monthlyStatus(b) {
    const a = num(b.allowance), left = num(b.allowance_left), over = Math.max(0, num(b.spent) - a);
    if (a === 0) return { text: 'No monthly amount' };
    if (left > 0) return { text: `${money(left)} left of ${money(a)}` };
    if (num(b.shortfall) > 0) return { text: `Allowance used · ${money(num(b.shortfall))} short`, cls: 'is-short' };
    if (over > 0) return { text: `Allowance used · ${money(over)} from reserves` };
    return { text: 'Allowance used' };
  }
  function monthlyBar(b) {
    const a = num(b.allowance), left = num(b.allowance_left);
    return h('div', { class: 'bar', 'aria-hidden': 'true' },
      a > 0 && left > 0 && h('i', { class: 'b-alw', style: { width: `${Math.min(100, (left / a) * 100)}%` } }));
  }

  // "Reserves": only saved (green) or short (red) money. Bars share one scale so they compare.
  function reservesStatus(v) {
    if (v > 0) return { text: `${money(v)} in reserves`, cls: 'is-good' };
    if (v < 0) return { text: `${money(-v)} short`, cls: 'is-short' };
    return { text: 'No reserves yet' };
  }
  function reservesBar(v, maxAbs, diverge) {
    const w = maxAbs > 0 ? (Math.abs(v) / maxAbs) * (diverge ? 50 : 100) : 0;
    return h('div', { class: `bar${diverge ? ' diverge' : ''}`, 'aria-hidden': 'true' },
      v > 0 && h('i', { class: 'b-res', style: { width: `${w}%` } }),
      v < 0 && h('i', { class: 'b-short', style: { width: `${w}%` } }));
  }

  function barKey(mode) {
    const item = (cls, label) => h('span', {}, h('i', { class: cls }), label);
    const parts = {
      monthly: [item('b-alw', 'Left this month')],
      reserves: [item('b-res', 'Saved'), item('b-short', 'Short')],
      both: [item('b-alw', 'Left this month'), item('b-res', 'Reserves'), item('b-short', 'Short')],
    }[mode];
    return h('div', { class: 'bar-key', 'aria-hidden': 'true' }, parts);
  }

  function categoryRows(envs, mode, month) {
    const maxAbs = Math.max(0, ...envs.map(e => Math.abs(reservesNow(e.b))));
    const diverge = envs.some(e => reservesNow(e.b) < 0);
    return h('ul', { class: 'cats' }, envs.map(({ cat, memberId, b }) => {
      const noAmount = cat.kind === 'separate' && allowanceFor(cat.id, memberId, month) == null;
      const who = cat.kind === 'separate' && UI.view === 'household' ? memberName(memberId) : null;
      let barEl, st;
      if (noAmount) { barEl = h('div', { class: 'bar', 'aria-hidden': 'true' }); st = { text: isMe(memberId) ? 'Set your amount in Settings' : 'Amount not set yet' }; }
      else if (mode === 'reserves') { const v = reservesNow(b); barEl = reservesBar(v, maxAbs, diverge); st = reservesStatus(v); }
      else if (mode === 'both') { barEl = bar(b); st = { text: statusText(b), cls: num(b.shortfall) > 0 ? 'is-short' : '' }; }
      else { barEl = monthlyBar(b); st = monthlyStatus(b); }
      return h('li', { class: 'cat' },
        h('div', { class: 'cat-top' },
          h('h3', { class: 'cat-name' }, cat.name, who && h('span', { class: 'who' }, who), kindBadge(cat.kind)),
          h('span', { class: 'cat-per' }, noAmount ? 'No amount yet' : `${money(b.allowance)}/mo`)),
        barEl,
        h('p', { class: `cat-status${st.cls ? ` ${st.cls}` : ''}` }, st.text));
    }));
  }

  function viewToggle(onchange) {
    if (!multi()) return null;
    const name = nextId('view');
    const opt = (value, label) => h('label', {}, h('input', { type: 'radio', name, value, checked: UI.view === value, onchange: () => {
      UI.view = value; localStorage.setItem('budget-view', value); onchange();
    } }), h('span', {}, label));
    return h('fieldset', { class: 'plain' }, h('legend', { class: 'vh' }, 'Show'), h('div', { class: 'seg' }, opt('mine', 'Mine'), opt('household', 'Household')));
  }

  function spendingSlices(envs) {
    const byCat = new Map();
    for (const e of envs) byCat.set(e.cat.id, (byCat.get(e.cat.id) || 0) + num(e.b.spent));
    let slices = [...byCat].filter(([, v]) => v > 0).map(([id, v]) => ({ cat: catById(id), value: round2(v) }))
      .sort((a, b) => a.cat.sort_order - b.cat.sort_order)
      .map(x => ({ label: x.cat.name, value: x.value, color: catColor(x.cat) }));
    const noColor = slices.filter(x => !x.color);
    if (noColor.length) {
      slices = slices.filter(x => x.color);
      slices.push({ label: 'Other', value: round2(noColor.reduce((t, x) => t + x.value, 0)), color: darkMq.matches ? '#6b6b6b' : '#9a9a9a' });
    }
    return { slices, total: round2(slices.reduce((t, x) => t + x.value, 0)) };
  }

  function legendList(slices, total) {
    return h('ul', { class: 'legend' }, slices.map(x => h('li', {},
      h('span', { class: 'sw', style: { background: x.color } }),
      h('span', { class: 'lg-name' }, x.label),
      h('span', { class: 'lg-val' }, `${money(x.value)} · ${Math.round((x.value / total) * 100)}%`))));
  }

  function purchaseRow(p) {
    const cat = catById(p.category_id);
    const meta = [p.note ? (cat ? cat.name : 'Unknown') : null, multi() ? memberName(p.member_id) : null, dayLabel(p.purchased_on)].filter(Boolean).join(' · ');
    return h('li', {}, h('button', { class: 'row', type: 'button', onclick: () => openPurchase(p) },
      h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, p.note || (cat ? cat.name : 'Purchase')), h('span', { class: 'row-meta' }, meta)),
      h('span', { class: `row-amt${num(p.amount) < 0 ? ' is-refund' : ''}` }, num(p.amount) < 0 ? `Refund ${money(-num(p.amount))}` : money(p.amount))));
  }

  /* ---------- Home (dashboard) ---------- */

  function renderHome() {
    const month = thisMonth();
    const envs = envelopes(UI.view, month);
    let monthly = 0, left = 0, spent = 0, reserves = 0;
    for (const e of envs) { monthly += num(e.b.allowance); left += num(e.b.allowance_left); spent += num(e.b.spent); reserves += reservesNow(e.b); }
    reserves = round2(reserves);
    const missing = missingAmounts();
    const now = new Date();
    const day = now.getDate(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const elapsed = day / days;
    const used = monthly > 0 ? Math.max(0, spent) / monthly : 0;

    const kpi = (label, value, cls, sub) => h('div', { class: 'kpi' },
      h('p', { class: 'kpi-label' }, label), h('p', { class: `kpi-value${cls ? ` ${cls}` : ''}` }, value), sub && h('p', { class: 'kpi-sub' }, sub));

    const catsBody = h('div', {});
    const fillCats = () => catsBody.replaceChildren(barKey(UI.barMode), categoryRows(envs, UI.barMode, month));
    fillCats();
    const modeName = nextId('bm');
    const modeSeg = h('fieldset', { class: 'plain' }, h('legend', { class: 'vh' }, 'Bar view'),
      h('div', { class: 'seg' }, [['monthly', 'Monthly'], ['reserves', 'Reserves'], ['both', 'Both']].map(([v, l]) =>
        h('label', {}, h('input', { type: 'radio', name: modeName, value: v, checked: UI.barMode === v, onchange: () => {
          UI.barMode = v; localStorage.setItem('budget-barmode', v); fillCats();
        } }), h('span', {}, l)))));

    const { slices, total } = spendingSlices(envs);
    const recent = S.purchases.filter(p => p.purchased_on <= todayIso()).slice(0, 5);

    show(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', {}, h('p', { class: 'eyebrow' }, S.household ? S.household.name : 'Your budget'), h('h1', {}, monthLabel(month))),
        viewToggle(renderHome)),
      missing.length ? h('div', { class: 'notice row-between' },
        h('span', {}, `Set your monthly amount for ${missing.map(c => c.name).join(' and ')}.`),
        h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => { sessionStorage.removeItem('budget-amounts-later'); renderYourAmounts(); } }, 'Set amounts')) : null,
      h('section', { class: 'kpis summary', 'aria-label': 'This month' },
        kpi('Left this month', money(left)),
        kpi('Spent', money(spent)),
        kpi('Monthly budget', money(monthly)),
        kpi('In reserves', reserves < 0 ? `${money(-reserves)} short` : money(reserves), reserves > 0 ? 'good' : reserves < 0 ? 'bad' : '')),
      h('section', { class: 'card pace', 'aria-labelledby': 'pace-h' },
        h('div', { class: 'pace-top' },
          h('h2', { id: 'pace-h' }, `Day ${day} of ${days}`),
          h('span', { class: 'muted' }, `${Math.round(used * 100)}% of the monthly budget spent · ${Math.round(elapsed * 100)}% of the month gone`)),
        h('div', { class: 'pace-track', 'aria-hidden': 'true' },
          h('div', { class: 'pace-fill', style: { width: `${Math.min(100, used * 100)}%` } }),
          h('div', { class: 'pace-mark', style: { left: `calc(${elapsed * 100}% - 1px)` } })),
        h('div', { class: 'pace-legend', 'aria-hidden': 'true' }, h('span', {}, h('i'), 'Spent'), h('span', {}, h('i', { class: 'm' }), 'Today'))),
      h('div', { class: 'dash' },
        h('section', { class: 'card', 'aria-labelledby': 'cats-h' },
          h('div', { class: 'card-head' }, h('h2', { id: 'cats-h' }, 'Categories'), modeSeg),
          catsBody),
        h('div', { class: 'dash-side' },
          h('section', { class: 'card', 'aria-labelledby': 'spend-h' },
            h('div', { class: 'card-head' }, h('h2', { id: 'spend-h' }, 'Spending this month'), h('a', { href: '#/charts' }, 'See charts')),
            total > 0 ? h('div', { class: 'donut-wrap' }, donut(slices, total), legendList(slices, total))
              : h('p', { class: 'muted small' }, 'Nothing spent yet this month.')),
          h('section', { class: 'card', 'aria-labelledby': 'recent-h' },
            h('div', { class: 'card-head' }, h('h2', { id: 'recent-h' }, 'Recent purchases'), h('a', { href: '#/history' }, 'See all')),
            recent.length ? h('ul', { class: 'recent' }, recent.map(purchaseRow))
              : h('div', { class: 'stack-sm' }, h('p', { class: 'muted small' }, 'No purchases yet.'),
                h('a', { class: 'link small', href: '#/import' }, 'Import a statement')))))));
  }

  /* ---------- Add / edit a purchase ---------- */

  function openDialog(title, body, { onClose } = {}) {
    const titleId = nextId('dt');
    dlg.setAttribute('aria-labelledby', titleId);
    dlg.replaceChildren(h('div', { class: 'dlg-head' },
      h('h2', { id: titleId }, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('x'))), body);
    const opener = document.activeElement;
    dlg.onclose = () => {
      if (onClose) onClose();
      if (opener && opener.isConnected) opener.focus();
      else { const h1 = main.querySelector('h1'); if (h1) h1.focus({ preventScroll: true }); }
    };
    dlg.showModal();
  }

  function categoryPicker(selectedId, legend = 'Category') {
    const name = nextId('pick');
    const cats = activeCats();
    const fs = h('fieldset', { class: 'chips' }, h('legend', { class: 'label' }, legend),
      h('div', { class: 'chip-row' }, cats.map(c => h('label', { class: 'chip' },
        h('input', { type: 'radio', name, value: c.id, checked: c.id === selectedId }), h('span', {}, c.name)))));
    return { el: fs, value: () => (fs.querySelector(`input[name="${name}"]:checked`) || {}).value || null, focus: () => (fs.querySelector('input') || fs).focus() };
  }

  function openPurchase(p = null) {
    if (!S.member || !S.categories.length) return;
    const editable = !p || isMe(p.member_id);
    if (p && !editable) return openPurchaseDetails(p);
    const amtId = nextId('amt'), dateId = nextId('date'), noteId = nextId('note'), refId = nextId('ref');
    const amt = h('input', { type: 'text', id: amtId, class: 'big-amount', inputmode: 'decimal', autocomplete: 'off', value: p ? String(Math.abs(num(p.amount))) : '', placeholder: '0.00' });
    const refund = h('input', { type: 'checkbox', id: refId, checked: p ? num(p.amount) < 0 : false });
    const date = h('input', { type: 'date', id: dateId, value: p ? p.purchased_on : todayIso(), max: '2100-12-31' });
    const note = h('input', { type: 'text', id: noteId, value: p ? p.note || '' : '', maxlength: 120, autocomplete: 'off', placeholder: 'Trader Joe’s' });
    const picker = categoryPicker(p ? p.category_id : null);
    const err = h('div', { class: 'error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, p ? 'Save changes' : 'Add purchase');

    let confirmDelete = false;
    const del = p && h('button', { class: 'btn btn-danger-quiet', type: 'button', onclick: async () => {
      if (!confirmDelete) { confirmDelete = true; del.textContent = 'Tap again to delete'; return; }
      del.disabled = true;
      try { ok(await sb.from('purchases').delete().eq('id', p.id)); await refresh(); dlg.close(); toast('Purchase deleted'); }
      catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); del.disabled = false; }
    } }, 'Delete purchase');

    const form = h('form', { class: 'stack', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.replaceChildren();
      for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      const problems = [];
      const value = parseAmount(amt.value);
      if (Number.isNaN(value) || value === 0) { amt.setAttribute('aria-invalid', 'true'); problems.push({ el: amt, msg: 'Enter the amount, like 12.50.' }); }
      const catId = picker.value();
      if (!catId) problems.push({ el: picker.el.querySelector('input'), msg: 'Choose a category.' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { date.setAttribute('aria-invalid', 'true'); problems.push({ el: date, msg: 'Choose the date.' }); }
      if (problems.length) return errorSummary(err, problems);
      const row = { category_id: catId, amount: refund.checked ? -value : value, purchased_on: date.value, note: note.value.trim() || null };
      save.disabled = true;
      try {
        if (p) ok(await sb.from('purchases').update(row).eq('id', p.id));
        else ok(await sb.from('purchases').insert({ ...row, household_id: S.member.household_id, member_id: S.member.id, source: 'manual' }));
        save.textContent = 'Saving\u2026';
        await refresh();
        dlg.close();
        toast(p ? 'Purchase updated' : `${money(row.amount)} added to ${catById(catId).name}`);
      } catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); save.disabled = false; }
    } },
      h('div', { class: 'field' }, h('label', { for: amtId }, 'Amount'),
        h('div', { class: 'money-input money-big' }, h('span', { 'aria-hidden': 'true' }, '$'), amt)),
      h('label', { class: 'check', for: refId }, refund, h('span', {}, 'This is a refund or return')),
      picker.el,
      h('div', { class: 'two' },
        h('div', { class: 'field' }, h('label', { for: dateId }, 'Date'), date),
        h('div', { class: 'field' }, h('label', { for: noteId }, 'Note (optional)'), note)),
      err, save, del || null);

    openDialog(p ? 'Edit purchase' : 'Add a purchase', form);
    if (!p) amt.focus();
  }

  function openPurchaseDetails(p) {
    const cat = catById(p.category_id);
    openDialog('Purchase', h('div', { class: 'stack' },
      h('p', { class: 'big-num' }, money(p.amount)),
      h('dl', { class: 'facts' },
        h('dt', {}, 'Category'), h('dd', {}, cat ? cat.name : 'Unknown'),
        h('dt', {}, 'Date'), h('dd', {}, dayLabel(p.purchased_on)),
        p.note && [h('dt', {}, 'Note'), h('dd', {}, p.note)],
        h('dt', {}, 'Logged by'), h('dd', {}, memberName(p.member_id))),
      h('p', { class: 'hint' }, 'Only the person who logged a purchase can change it.')));
  }

  /* ---------- History ---------- */

  const wideMq = window.matchMedia('(min-width: 960px)');
  wideMq.addEventListener('change', () => { if (S.member && S.categories.length && /history/.test(location.hash)) renderHistory(); });
  UI.sort = { key: 'date', dir: 'desc' };

  function monthNav(month, set) {
    const first = [...S.purchases.map(p => monthOf(p.purchased_on)), ...S.allowances.map(a => a.effective_from)].sort()[0] || thisMonth();
    const last = thisMonth();
    const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Previous month, ${monthLabel(addMonths(month, -1))}`, disabled: month <= first, onclick: () => set(addMonths(month, -1)) }, icon('left'));
    const next = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Next month, ${monthLabel(addMonths(month, 1))}`, disabled: month >= last, onclick: () => set(addMonths(month, 1)) }, icon('right'));
    return h('div', { class: 'month-nav' }, prev, h('p', { class: 'month-title', 'aria-live': 'polite' }, monthLabel(month)), next);
  }

  function historyTable(list, total) {
    const sortBtn = (key, label) => {
      const on = UI.sort.key === key;
      return h('button', { class: 'sort', type: 'button', onclick: () => {
        UI.sort = { key, dir: on && UI.sort.dir === 'desc' ? 'asc' : 'desc' };
        renderHistory();
        const again = main.querySelector(`th[data-key="${key}"] .sort`);
        if (again) again.focus();
      } }, label, on && icon(UI.sort.dir === 'desc' ? 'down' : 'up'));
    };
    const th = (key, label, cls) => h('th', { scope: 'col', class: cls, 'data-key': key, 'aria-sort': UI.sort.key === key ? (UI.sort.dir === 'desc' ? 'descending' : 'ascending') : null }, sortBtn(key, label));
    const showWho = multi();
    return h('div', { class: 'card tbl-card' }, h('table', { class: 'htable' },
      h('caption', { class: 'vh' }, 'Purchases'),
      h('thead', {}, h('tr', {},
        th('date', 'Date'),
        h('th', { scope: 'col' }, 'Description'),
        h('th', { scope: 'col' }, 'Category'),
        showWho && h('th', { scope: 'col' }, 'Logged by'),
        h('th', { scope: 'col' }, 'Source'),
        th('amount', 'Amount', 'n'))),
      h('tbody', {}, list.map(p => {
        const cat = catById(p.category_id);
        return h('tr', {},
          h('td', { class: 'tnum' }, dateFromIso(p.purchased_on).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })),
          h('td', { class: 'desc' }, h('button', { type: 'button', onclick: () => openPurchase(p) }, p.note || (cat ? cat.name : 'Purchase'))),
          h('td', {}, cat ? [cat.name, ' ', kindBadge(cat.kind)] : 'Unknown'),
          showWho && h('td', {}, memberName(p.member_id)),
          h('td', { class: 'muted' }, p.source === 'import' ? 'Imported' : p.source === 'bank' ? 'Bank' : 'Added'),
          h('td', { class: `n${num(p.amount) < 0 ? ' is-refund' : ''}` }, num(p.amount) < 0 ? `Refund ${money(-num(p.amount))}` : money(p.amount)));
      })),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: showWho ? 5 : 4 }, `${list.length} ${list.length === 1 ? 'purchase' : 'purchases'}`), h('td', { class: 'n' }, money(total))))));
  }

  function renderHistory() {
    const month = UI.historyMonth || thisMonth();
    const end = addMonths(month, 1);
    const catSel = h('select', { id: nextId('cf'), onchange: e => { UI.historyCat = e.target.value; renderHistory(); const s = main.querySelector('.filter select'); if (s) s.focus(); } },
      h('option', { value: '' }, 'All categories'),
      [...S.categories].sort((a, b) => a.sort_order - b.sort_order).map(c => h('option', { value: c.id, selected: UI.historyCat === c.id }, c.name + (c.archived ? ' (hidden)' : ''))));
    let list = S.purchases.filter(p => p.purchased_on >= month && p.purchased_on < end && (!UI.historyCat || p.category_id === UI.historyCat));
    const total = list.reduce((t, p) => t + num(p.amount), 0);

    let body;
    if (!list.length) {
      body = h('div', { class: 'card empty' },
        h('p', {}, UI.historyCat ? 'No purchases in this category this month.' : 'No purchases this month yet.'),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openPurchase() }, 'Add a purchase'));
    } else if (wideMq.matches) {
      const dir = UI.sort.dir === 'desc' ? -1 : 1;
      list = [...list].sort((a, b) => UI.sort.key === 'amount'
        ? (num(a.amount) - num(b.amount)) * dir
        : (a.purchased_on === b.purchased_on ? (a.created_at < b.created_at ? -1 : 1) : a.purchased_on < b.purchased_on ? -1 : 1) * dir);
      body = historyTable(list, total);
    } else {
      const groups = new Map();
      for (const p of list) { if (!groups.has(p.purchased_on)) groups.set(p.purchased_on, []); groups.get(p.purchased_on).push(p); }
      body = h('div', { class: 'stack' }, [...groups].map(([day, ps]) => h('section', { class: 'day' },
        h('h2', { class: 'day-h' }, dayLabel(day)),
        h('ul', { class: 'rows card' }, ps.map(p => {
          const cat = catById(p.category_id);
          const meta = [p.note ? (cat ? cat.name : 'Unknown') : null, multi() ? memberName(p.member_id) : null, p.source === 'import' ? 'Imported' : null].filter(Boolean).join(' · ');
          return h('li', {}, h('button', { class: 'row', type: 'button', onclick: () => openPurchase(p) },
            h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, p.note || (cat ? cat.name : 'Purchase')), meta && h('span', { class: 'row-meta' }, meta)),
            h('span', { class: `row-amt${num(p.amount) < 0 ? ' is-refund' : ''}` }, num(p.amount) < 0 ? `Refund ${money(-num(p.amount))}` : money(p.amount))));
        })))));
    }

    show(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('h1', {}, 'History'),
        h('a', { class: 'btn btn-quiet btn-sm', href: '#/import' }, icon('file'), 'Import a statement')),
      h('div', { class: 'toolbar' },
        monthNav(month, m => { UI.historyMonth = m; renderHistory(); }),
        h('div', { class: 'filter' }, h('label', { class: 'label', for: catSel.id }, 'Category'), catSel)),
      h('p', { class: 'small muted' }, `${list.length} ${list.length === 1 ? 'purchase' : 'purchases'} · ${money(total)}`),
      body));
  }

  /* ---------- Statement import ---------- */

  function renderImport() {
    if (UI.importData) return renderImportReview();
    const fileId = nextId('file');
    const err = h('p', { class: 'error', role: 'alert' });
    const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
    const input = h('input', { type: 'file', id: fileId, class: 'vh', accept: '.pdf,.csv,.ofx,.qfx,.txt,application/pdf,text/csv', onchange: async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      err.textContent = '';
      status.textContent = `Reading ${file.name}…`;
      try {
        const res = await window.BudgetImport.readFile(file);
        if (!res.rows.length) throw new Error('No purchases were found in this file. If it’s a scanned PDF, try the CSV download from your card’s website.');
        const existing = new Set();
        const fps = res.rows.map(r => r.fingerprint);
        for (let i = 0; i < fps.length; i += 200) {
          const got = ok(await sb.from('purchases').select('external_id').in('external_id', fps.slice(i, i + 200)));
          got.forEach(g => existing.add(g.external_id));
        }
        UI.importData = { fileName: file.name, format: res.format, rows: res.rows.map(r => ({ ...r, dup: existing.has(r.fingerprint), categoryId: suggestCategory(r.description) })) };
        renderImportReview();
      } catch (ex) {
        status.textContent = '';
        err.textContent = friendly(ex);
        input.value = '';
      }
    } });

    show(h('div', { class: 'stack-lg' },
      h('div', { class: 'stack' },
        h('a', { href: '#/history', class: 'back' }, icon('left'), 'History'),
        h('h1', {}, 'Import a statement'),
        h('p', { class: 'muted' }, 'Add a month of purchases at once from your card statement. You’ll review every purchase before anything is saved.')),
      h('div', { class: 'card stack' },
        h('label', { class: 'btn btn-primary file-btn', for: fileId }, icon('file'), 'Choose a file'), input,
        status, err,
        h('ul', { class: 'hint-list' },
          h('li', {}, 'PDF statements, plus CSV, OFX, and QFX downloads from your card’s website.'),
          h('li', {}, 'The file is read on this device. It’s never uploaded or stored; only the purchases you approve are saved.'),
          h('li', {}, 'Card payments are skipped, and purchases you’ve already imported are left out.'))),
      ));
  }

  // Use the category of the last purchase from the same merchant, if there is one.
  function suggestCategory(desc) {
    const key = window.BudgetImport.merchantKey(desc);
    if (!key) return null;
    const hit = S.purchases.find(p => p.note && window.BudgetImport.merchantKey(p.note) === key && catById(p.category_id) && !catById(p.category_id).archived);
    return hit ? hit.category_id : null;
  }

  function renderImportReview() {
    const data = UI.importData;
    const cats = activeCats();
    const err = h('div', { class: 'error', role: 'alert' });
    const summary = h('p', { class: 'small muted', 'aria-live': 'polite' });
    const checks = [];

    data.rows.forEach(r => { if (r.include === undefined) r.include = !r.dup && r.kind !== 'payment'; });

    const update = () => {
      const chosen = data.rows.filter(r => r.include);
      const total = chosen.reduce((t, r) => t + r.amount, 0);
      const missing = chosen.filter(r => !r.categoryId).length;
      summary.textContent = `${chosen.length} selected · ${money(total)}${missing ? ` · ${missing} need a category` : ''}`;
      save.textContent = chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? 'purchase' : 'purchases'}` : 'Add purchases';
    };

    const catSelect = (r, label) => h('select', { 'aria-label': label, onchange: e => { r.categoryId = e.target.value || null; update(); } },
      h('option', { value: '' }, 'Choose a category'),
      cats.map(c => h('option', { value: c.id, selected: r.categoryId === c.id }, c.name)));

    const bulk = h('select', { id: nextId('bulk') }, h('option', { value: '' }, 'Choose a category'), cats.map(c => h('option', { value: c.id }, c.name)));
    const applyBulk = h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => {
      if (!bulk.value) { bulk.focus(); return; }
      data.rows.forEach(r => { if (r.include && !r.categoryId) r.categoryId = bulk.value; });
      renderImportReview();
    } }, 'Apply');

    const rows = data.rows.map((r, i) => {
      const id = `imp-${i}`;
      const cb = h('input', { type: 'checkbox', id, checked: r.include, disabled: r.dup, onchange: e => { r.include = e.target.checked; update(); } });
      checks.push(cb);
      const flag = r.dup ? 'Already imported' : r.kind === 'payment' ? 'Card payment, skipped' : r.kind === 'refund' ? 'Refund' : null;
      return h('li', { class: `imp-row${r.dup ? ' is-dup' : ''}` },
        h('div', { class: 'imp-top' },
          cb,
          h('label', { for: id, class: 'imp-label' },
            h('span', { class: 'row-title' }, r.description),
            h('span', { class: 'row-meta' }, dayLabel(r.date), flag && ` · ${flag}`)),
          h('span', { class: `row-amt${r.amount < 0 ? ' is-refund' : ''}` }, money(r.amount))),
        !r.dup && catSelect(r, `Category for ${r.description}`));
    });

    const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      err.replaceChildren();
      const chosen = data.rows.filter(r => r.include);
      if (!chosen.length) { err.append(h('p', {}, 'Select at least one purchase.')); return; }
      const missing = chosen.filter(r => !r.categoryId);
      if (missing.length) { err.append(h('p', {}, `Choose a category for ${missing.length} selected ${missing.length === 1 ? 'purchase' : 'purchases'}, or unselect ${missing.length === 1 ? 'it' : 'them'}.`)); bulk.focus(); return; }
      save.disabled = true; save.textContent = 'Saving…';
      try {
        ok(await sb.from('purchases').insert(chosen.map(r => ({
          household_id: S.member.household_id, member_id: S.member.id, category_id: r.categoryId,
          amount: r.amount, purchased_on: r.date, note: r.description.slice(0, 120), source: 'import', status: 'posted', external_id: r.fingerprint,
        }))));
        UI.importData = null;
        UI.historyMonth = monthOf(chosen.map(r => r.date).sort().pop());
        toast(`${chosen.length} ${chosen.length === 1 ? 'purchase' : 'purchases'} added`);
        await loadData();
        location.hash = '#/history';
      } catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); save.disabled = false; update(); }
    } }, 'Add purchases');

    const dupCount = data.rows.filter(r => r.dup).length;
    const payCount = data.rows.filter(r => r.kind === 'payment').length;
    show(h('div', { class: 'stack-lg' },
      h('div', { class: 'stack' },
        h('button', { class: 'back', type: 'button', onclick: () => { UI.importData = null; renderImport(); } }, icon('left'), 'Choose a different file'),
        h('h1', {}, 'Review purchases'),
        h('p', { class: 'muted' }, `${data.rows.length} found in ${data.fileName}.`,
          payCount ? ` ${payCount} card ${payCount === 1 ? 'payment is' : 'payments are'} unselected.` : '',
          dupCount ? ` ${dupCount} already imported.` : '')),
      h('div', { class: 'card stack' },
        h('label', { class: 'label', for: bulk.id }, 'Category for selected purchases without one'),
        h('div', { class: 'inline' }, bulk, applyBulk)),
      h('ul', { class: 'imp-list card' }, rows),
      h('div', { class: 'sticky-save stack' }, summary, err, save)));
    update();
  }

  /* ---------- Charts ---------- */

  function chartTable(caption, head, rows) {
    return h('details', { class: 'tbl' }, h('summary', {}, 'Show as a table'),
      h('table', {}, h('caption', { class: 'vh' }, caption),
        h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { scope: 'col', class: i ? 'n' : null }, x)))),
        h('tbody', {}, rows.map(r => h('tr', {}, r.map((x, i) => i ? h('td', { class: 'n' }, x) : h('th', { scope: 'row' }, x)))))));
  }

  function donut(slices, total, cls = 'donut') {
    const R = 80, r = 54, C = 100;
    const g = s('g', {});
    let a0 = -Math.PI / 2;
    const gap = slices.length > 1 ? 0.014 : 0;
    for (const sl of slices) {
      const frac = sl.value / total;
      const a1 = a0 + frac * Math.PI * 2;
      const s0 = a0 + gap, s1 = Math.max(s0 + 0.001, a1 - gap);
      const large = s1 - s0 > Math.PI ? 1 : 0;
      const p = (rad, ang) => `${C + rad * Math.cos(ang)} ${C + rad * Math.sin(ang)}`;
      const d = slices.length === 1
        ? `M${C} ${C - R}A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}L${C - 0.01} ${C - r}A${r} ${r} 0 1 0 ${C} ${C - r}Z`
        : `M${p(R, s0)}A${R} ${R} 0 ${large} 1 ${p(R, s1)}L${p(r, s1)}A${r} ${r} 0 ${large} 0 ${p(r, s0)}Z`;
      g.append(s('path', { d, fill: sl.color, class: 'slice' }, s('title', {}, `${sl.label}: ${money(sl.value)} (${Math.round(frac * 100)}%)`)));
      a0 = a1;
    }
    return s('svg', { viewBox: '0 0 200 200', class: cls, role: 'img', 'aria-label': `Spending by category, ${money(total)} total` }, g,
      s('text', { x: C, y: C + 2, 'text-anchor': 'middle', class: 'donut-total' }, money(total)),
      s('text', { x: C, y: C + 22, 'text-anchor': 'middle', class: 'donut-sub' }, 'spent'));
  }

  function renderCharts() {
    const month = UI.chartsMonth || thisMonth();
    const current = month === thisMonth();
    const envs = envelopes(UI.view, month).filter(e => num(e.b.allowance) > 0 || num(e.b.spent) !== 0 || num(e.b.reserves_start) !== 0);
    const label = e => e.cat.kind === 'separate' && UI.view === 'household' ? `${e.cat.name} (${memberName(e.memberId)})` : e.cat.name;

    // 1. Spending by category.
    const { slices, total: spent } = spendingSlices(envs);
    const spendCard = h('section', { class: 'card', 'aria-labelledby': 'c1' },
      h('div', { class: 'card-head' }, h('h2', { id: 'c1' }, 'Spending by category')),
      spent > 0 ? [
        h('div', { class: 'donut-wrap lg' }, donut(slices, spent, 'donut donut-lg'), legendList(slices, spent)),
        chartTable('Spending by category', ['Category', 'Spent', 'Share'], slices.map(x => [x.label, money(x.value), `${Math.round((x.value / spent) * 100)}%`])),
      ] : h('p', { class: 'muted' }, 'No spending recorded for this month.'));

    // 2. Spent vs. monthly amount: every row the same length; each row is scaled to its own budget.
    const rows2 = envs.filter(e => num(e.b.allowance) > 0 || num(e.b.spent) > 0);
    const anyOver = rows2.some(e => num(e.b.allowance) > 0 && num(e.b.spent) > num(e.b.allowance));
    const spentVs = h('section', { class: 'card', 'aria-labelledby': 'c2' },
      h('div', { class: 'card-head' }, h('h2', { id: 'c2' }, 'Spent vs. monthly amount')),
      h('div', { class: 'key', 'aria-hidden': 'true' },
        h('span', {}, h('i', { class: 'k-within' }), 'Spent'),
        anyOver && h('span', {}, h('i', { class: 'k-over' }), 'Spent from reserves'),
        h('span', {}, h('i', { class: 'k-track' }), 'Left of the monthly amount')),
      h('ul', { class: 'hbars', role: 'list' }, rows2.map(e => {
        const a = num(e.b.allowance), sp = Math.max(0, num(e.b.spent));
        const scale = Math.max(a, sp) || 1;
        const within = a > 0 ? Math.min(sp, a) : 0, over = a > 0 ? Math.max(0, sp - a) : 0, none = a > 0 ? 0 : sp;
        return h('li', {},
          h('div', { class: 'hb-top' }, h('span', { class: 'hb-name' }, label(e)),
            h('span', { class: 'hb-val' }, a > 0 ? `${money(sp)} of ${money(a)} · ${Math.round((sp / a) * 100)}%` : `${money(sp)} · no monthly amount`)),
          h('div', { class: 'hb-bar', 'aria-hidden': 'true' },
            within > 0 && h('i', { class: 'k-within', style: { width: `${(within / scale) * 100}%` } }),
            over > 0 && h('i', { class: 'k-over', style: { width: `${(over / scale) * 100}%` } }),
            none > 0 && h('i', { class: 'k-none', style: { width: '100%' } })));
      })),
      chartTable('Spent vs. monthly amount', ['Category', 'Spent', 'Monthly amount'], rows2.map(e => [label(e), money(Math.max(0, num(e.b.spent))), money(e.b.allowance)])));

    // 3. Reserves by category (negative = short). This month: right now; past months: at month end.
    const resOf = e => current ? reservesNow(e.b) : round2(num(e.b.reserves_end));
    const rows3 = envs.filter(e => resOf(e) !== 0 || num(e.b.allowance) > 0);
    const max3 = Math.max(0, ...rows3.map(e => Math.abs(resOf(e))));
    const anyNeg = rows3.some(e => resOf(e) < 0);
    const reservesCard = h('section', { class: 'card wide', 'aria-labelledby': 'c3' },
      h('div', { class: 'card-head' }, h('h2', { id: 'c3' }, current ? 'Reserves right now' : `Reserves at the end of ${monthName(month)}`)),
      rows3.some(e => resOf(e) !== 0) ? [
        h('div', { class: 'key', 'aria-hidden': 'true' }, h('span', {}, h('i', { class: 'b-res' }), 'Saved'), anyNeg && h('span', {}, h('i', { class: 'b-short' }), 'Short')),
        h('ul', { class: 'dbars', role: 'list' }, rows3.map(e => {
          const v = resOf(e);
          return h('li', {}, h('span', { class: 'hb-name' }, label(e)), reservesBar(v, max3, anyNeg),
            h('span', { class: `hb-val${v < 0 ? ' is-short' : ''}` }, v < 0 ? `${money(-v)} short` : money(v)));
        })),
        chartTable('Reserves by category', ['Category', 'Reserves'], rows3.map(e => [label(e), resOf(e) < 0 ? `${money(-resOf(e))} short` : money(resOf(e))])),
      ] : h('p', { class: 'muted' }, 'No reserves yet. Money you don’t spend in a month shows up here.'));

    show(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('h1', {}, 'Charts'), viewToggle(renderCharts)),
      monthNav(month, m => { UI.chartsMonth = m; renderCharts(); }),
      h('div', { class: 'chart-grid' }, spendCard, spentVs, reservesCard)));
  }
  darkMq.addEventListener('change', () => { if (!S.member) return; if ((location.hash || '').includes('charts')) renderCharts(); else if (!location.hash || location.hash === '#/') renderHome(); });

  /* ---------- Settings ---------- */

  function effectiveChoice(name) {
    const now = thisMonth(), next = addMonths(now, 1);
    return {
      el: h('fieldset', { class: 'stack-sm' }, h('legend', { class: 'label' }, 'Starting'),
        h('div', { class: 'seg' },
          h('label', {}, h('input', { type: 'radio', name, value: now, checked: true }), h('span', {}, `This month (${monthName(now)})`)),
          h('label', {}, h('input', { type: 'radio', name, value: next }), h('span', {}, `Next month (${monthName(next)})`))),
        h('p', { class: 'hint' }, 'Earlier months keep the amount they had.')),
      value: () => (document.querySelector(`input[name="${name}"]:checked`) || {}).value || now,
    };
  }

  async function setAmount(cat, memberId, amount, from) {
    ok(await sb.from('allowances').upsert({
      household_id: S.member.household_id, category_id: cat.id, member_id: memberId, amount, effective_from: from,
    }, { onConflict: 'category_id,member_id,effective_from' }));
    // A change made for this month replaces one scheduled for later only if the user asks again; keep both.
  }

  function openCategoryEditor(cat = null) {
    const nameId = nextId('cn');
    const nameIn = h('input', { type: 'text', id: nameId, value: cat ? cat.name : '', maxlength: 40, autocomplete: 'off' });
    const memberId = cat && cat.kind === 'separate' ? S.member.id : null;
    const current = cat ? allowanceFor(cat.id, memberId, thisMonth()) : null;
    const amt = amountField(nextId('ca'), current == null ? '' : current, cat && cat.kind === 'separate' ? 'Your monthly amount' : 'Monthly amount');
    const kindName = nextId('kind');
    const kind = !cat && h('fieldset', { class: 'stack-sm' }, h('legend', { class: 'label' }, 'Who it’s for'),
      h('div', { class: 'seg' },
        h('label', {}, h('input', { type: 'radio', name: kindName, value: 'shared', checked: true }), h('span', {}, 'Shared')),
        h('label', {}, h('input', { type: 'radio', name: kindName, value: 'separate' }), h('span', {}, 'Separate'))),
      h('p', { class: 'hint' }, 'Shared: one budget for the household. Separate: each person sets their own amount. This can’t be changed later.'));
    const eff = effectiveChoice(nextId('eff'));
    const err = h('div', { class: 'error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, cat ? 'Save' : 'Add category');
    const others = cat && cat.kind === 'separate' && multi() ? S.members.filter(m => !isMe(m.id)).map(m => {
      const a = allowanceFor(cat.id, m.id, thisMonth());
      return `${m.display_name}: ${a == null ? 'not set' : `${money(a)}/mo`}`;
    }) : [];
    const sched = cat && scheduledChange(cat.id, memberId);

    const hide = cat && h('button', { class: 'btn btn-danger-quiet', type: 'button', onclick: async () => {
      hide.disabled = true;
      try { ok(await sb.from('categories').update({ archived: true }).eq('id', cat.id)); await refresh(); dlg.close(); toast(`${cat.name} hidden`); }
      catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); hide.disabled = false; }
    } }, 'Hide this category');

    const form = h('form', { class: 'stack', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.replaceChildren();
      for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      const problems = [];
      const nm = nameIn.value.trim();
      const value = parseAmount(amt.input.value);
      if (!nm) { nameIn.setAttribute('aria-invalid', 'true'); problems.push({ el: nameIn, msg: 'Give the category a name.' }); }
      else if (S.categories.some(c => c.name.toLowerCase() === nm.toLowerCase() && (!cat || c.id !== cat.id))) { nameIn.setAttribute('aria-invalid', 'true'); problems.push({ el: nameIn, msg: `There’s already a category called “${nm}”${S.categories.find(c => c.name.toLowerCase() === nm.toLowerCase()).archived ? ' (hidden). Unhide it instead' : ''}.` }); }
      if (Number.isNaN(value)) { amt.input.setAttribute('aria-invalid', 'true'); problems.push({ el: amt.input, msg: 'Enter a monthly amount, like 125.' }); }
      if (problems.length) return errorSummary(err, problems);
      save.disabled = true;
      try {
        const from = eff.value();
        if (cat) {
          if (nm !== cat.name) ok(await sb.from('categories').update({ name: nm }).eq('id', cat.id));
          if (value !== current || from !== thisMonth()) await setAmount(cat, memberId, value, from);
          toast(from === thisMonth() ? 'Saved' : `Saved. ${money(value)} starts in ${monthName(from)}.`);
        } else {
          const k = (form.querySelector(`input[name="${kindName}"]:checked`) || {}).value || 'shared';
          const order = Math.max(0, ...S.categories.map(c => c.sort_order)) + 1;
          const created = ok(await sb.from('categories').insert({ household_id: S.member.household_id, name: nm, kind: k, sort_order: order }).select('id, name, kind'))[0];
          await setAmount(created, k === 'separate' ? S.member.id : null, value, from);
          toast(`${nm} added`);
        }
        await refresh();
        dlg.close();
      } catch (ex) { err.replaceChildren(h('p', {}, friendly(ex))); save.disabled = false; }
    } },
      h('div', { class: 'field' }, h('label', { for: nameId }, 'Name'), nameIn),
      kind || null,
      amt.el,
      sched && h('p', { class: 'hint' }, `Already scheduled: ${money(sched.amount)} from ${monthLabel(sched.effective_from)}.`),
      others.length ? h('p', { class: 'hint' }, `Others set their own amounts. ${others.join(' · ')}`) : null,
      eff.el, err, save, hide || null);
    openDialog(cat ? `Edit ${cat.name}` : 'Add a category', form);
    if (!cat) nameIn.focus();
  }

  async function moveCategory(cat, dir) {
    const list = activeCats();
    const i = list.findIndex(c => c.id === cat.id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    const other = list[j];
    try {
      ok(await sb.from('categories').update({ sort_order: other.sort_order }).eq('id', cat.id));
      ok(await sb.from('categories').update({ sort_order: cat.sort_order }).eq('id', other.id));
      if (other.sort_order === cat.sort_order) ok(await sb.from('categories').update({ sort_order: cat.sort_order + dir }).eq('id', cat.id));
      await loadData();
      renderSettings();
      const btn = main.querySelector(`[data-move="${cat.id}:${dir}"]`) || main.querySelector(`[data-move^="${cat.id}:"]`);
      if (btn) btn.focus();
    } catch (ex) { toast(friendly(ex)); }
  }

  function openInvite() {
    const out = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Creating an invite link…'));
    openDialog('Invite someone', out);
    (async () => {
      try {
        const code = ok(await sb.rpc('create_invite'));
        const link = `${location.origin}${location.pathname}#join=${code}`;
        const field = h('input', { type: 'text', id: nextId('link'), value: link, readonly: true });
        const copy = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
          try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch (_) { field.select(); toast('Select the link and copy it'); }
        } }, 'Copy link');
        const share = navigator.share && h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => navigator.share({ title: 'Join our budget', text: 'Join our household budget', url: link }).catch(() => {}) }, 'Share…');
        out.replaceChildren(
          h('p', {}, 'Send this link to the person you want to add. It works once and expires in 7 days.'),
          h('div', { class: 'field' }, h('label', { for: field.id }, 'Invite link'), field),
          ...[copy, share].filter(Boolean),
          h('p', { class: 'hint' }, 'They sign in with their own account, then set their own amounts for separate categories.'));
        copy.focus();
      } catch (ex) { out.replaceChildren(h('p', { class: 'error' }, friendly(ex))); }
    })();
  }

  function openTextEdit(title, label, value, max, onSave) {
    const id = nextId('te');
    const input = h('input', { type: 'text', id, value, maxlength: max, autocomplete: 'off' });
    const err = h('p', { class: 'error', role: 'alert' });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save');
    openDialog(title, h('form', { class: 'stack', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (!input.value.trim()) { err.textContent = `Enter a ${label.toLowerCase()}.`; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      btn.disabled = true;
      try { await onSave(input.value.trim()); await refresh(); dlg.close(); toast('Saved'); }
      catch (ex) { err.textContent = friendly(ex); btn.disabled = false; }
    } }, h('div', { class: 'field' }, h('label', { for: id }, label), input), err, btn));
    input.focus();
  }

  function exportCsv() {
    const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['Date', 'Category', 'Amount', 'Note', 'Logged by', 'Source'].map(q).join(',')];
    for (const p of [...S.purchases].sort((a, b) => (a.purchased_on < b.purchased_on ? -1 : 1))) {
      const c = catById(p.category_id);
      lines.push([p.purchased_on, c ? c.name : '', num(p.amount).toFixed(2), p.note || '', memberName(p.member_id), p.source].map(q).join(','));
    }
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `budget-purchases-${todayIso()}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported ${S.purchases.length} purchases`);
  }

  function renderSettings() {
    const month = thisMonth();
    const cats = activeCats();
    const hidden = S.categories.filter(c => c.archived);
    const owner = S.member.role === 'owner';

    const catRows = cats.map((c, i) => {
      const mid = c.kind === 'separate' ? S.member.id : null;
      const a = allowanceFor(c.id, mid, month);
      const sched = scheduledChange(c.id, mid);
      return h('li', { class: 'set-row' },
        h('div', { class: 'set-main' },
          h('span', { class: 'row-title' }, h('span', { class: 'cat-label' }, c.name), kindBadge(c.kind)),
          h('span', { class: 'row-meta' }, a == null ? 'No amount yet' : `${money(a)}/mo${c.kind === 'separate' ? ' (yours)' : ''}`,
            sched ? ` · ${money(sched.amount)} from ${monthName(sched.effective_from)}` : '')),
        h('div', { class: 'set-actions' },
          h('button', { class: 'icon-btn', type: 'button', 'data-move': `${c.id}:-1`, 'aria-label': `Move ${c.name} up`, disabled: i === 0, onclick: () => moveCategory(c, -1) }, icon('up')),
          h('button', { class: 'icon-btn', type: 'button', 'data-move': `${c.id}:1`, 'aria-label': `Move ${c.name} down`, disabled: i === cats.length - 1, onclick: () => moveCategory(c, 1) }, icon('down')),
          h('button', { class: 'btn btn-quiet btn-sm', type: 'button', 'aria-label': `Edit ${c.name}`, onclick: () => openCategoryEditor(c) }, 'Edit')));
    });

    const section = (title, ...kids) => {
      const id = `s-${title.replace(/\W/g, '')}`;
      return h('section', { class: 'section', 'aria-labelledby': id }, h('h2', { id }, title), ...kids);
    };

    const left = h('div', { class: 'stack-lg' },
      section('Categories and amounts',
        h('p', { class: 'hint' }, 'Change a name or amount any time. New amounts can start this month or next; earlier months keep what they had.'),
        h('ul', { class: 'card set-list' }, catRows),
        h('div', {}, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openCategoryEditor() }, icon('plus'), 'Add a category')),
        hidden.length ? h('div', { class: 'stack-sm' },
          h('h3', { class: 'label' }, 'Hidden categories'),
          h('ul', { class: 'card set-list' }, hidden.map(c => h('li', { class: 'set-row' },
            h('span', { class: 'row-title' }, c.name),
            h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: async () => {
              try { ok(await sb.from('categories').update({ archived: false }).eq('id', c.id)); toast(`${c.name} is back`); await refresh(); }
              catch (ex) { toast(friendly(ex)); }
            } }, 'Unhide')))),
          h('p', { class: 'hint' }, 'Hidden categories keep their purchases and history.')) : null));

    const right = h('div', { class: 'stack-lg' },
      section('Household',
        h('ul', { class: 'card set-list' },
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-meta' }, 'Household name'), h('span', { class: 'row-title' }, S.household ? S.household.name : '')),
            owner && h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => openTextEdit('Rename household', 'Household name', S.household.name, 60,
              async v => ok(await sb.from('households').update({ name: v }).eq('id', S.household.id))) }, 'Rename')),
          S.members.map(m => h('li', { class: 'set-row' },
            h('div', { class: 'set-main' },
              h('span', { class: 'row-title' }, m.display_name, isMe(m.id) ? ' (you)' : ''),
              h('span', { class: 'row-meta' }, m.role === 'owner' ? 'Owner' : 'Member'))))),
        owner ? h('div', {}, h('button', { class: 'btn btn-quiet', type: 'button', onclick: openInvite }, 'Invite someone'))
          : h('p', { class: 'hint' }, 'The household owner can invite people.')),

      section('You',
        h('ul', { class: 'card set-list' },
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-meta' }, 'Your name'), h('span', { class: 'row-title' }, S.member.display_name)),
            h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => openTextEdit('Your name', 'Name', S.member.display_name, 40,
              async v => ok(await sb.from('members').update({ display_name: v }).eq('id', S.member.id))) }, 'Change')),
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-meta' }, 'Signed in as'), h('span', { class: 'row-title' }, S.user.email || '')),
            h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: async () => { await sb.auth.signOut(); } }, 'Sign out')))),

      section('Your data',
        h('ul', { class: 'card set-list' },
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-title' }, 'Import a statement'), h('span', { class: 'row-meta' }, 'PDF, CSV, OFX, or QFX from your card')),
            h('a', { class: 'btn btn-quiet btn-sm', href: '#/import' }, 'Import')),
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-title' }, 'Export purchases'), h('span', { class: 'row-meta' }, 'A CSV file you can open in a spreadsheet')),
            h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: exportCsv }, 'Export')),
          h('li', { class: 'set-row' },
            h('div', { class: 'set-main' }, h('span', { class: 'row-title' }, 'Connect a bank account'), h('span', { class: 'row-meta' }, 'Coming later. For now, add purchases by hand or import a statement.'))))),

      section('Install on your phone',
        h('ul', { class: 'hint-list' },
          h('li', {}, 'iPhone: open this page in Safari, tap Share, then Add to Home Screen.'),
          h('li', {}, 'Android: open it in Chrome, tap the menu, then Install app.'))));

    show(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('h1', {}, 'Settings')),
      h('div', { class: 'settings-grid' }, left, right)));
  }

  /* ---------- Start ---------- */

  document.querySelectorAll('[data-act="add"]').forEach(b => b.addEventListener('click', () => openPurchase()));

  sb.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT' && S.user) {
      S = EMPTY();
      UI.importData = null;
      setShell(false);
      dlg.open && dlg.close();
      renderSignIn();
    }
  });

  captureJoinLink();
  load().catch(ex => {
    setShell(false);
    show(h('div', { class: 'boot' },
      h('h1', { class: 'boot-t' }, 'Budget'),
      h('p', { class: 'error' }, friendly(ex)),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => location.reload() }, 'Try again')));
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
