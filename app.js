/* Budget: app.
   Step 2: sign in, set up a household with its starting categories, and show this month's bars. */
(() => {
  'use strict';

  const CFG = window.BUDGET_CONFIG;
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    db: { schema: 'budget' },
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const main = document.getElementById('main');
  const toastEl = document.getElementById('toast');

  const STARTERS = [
    { name: 'Groceries', kind: 'shared', amount: 450 },
    { name: 'Gas', kind: 'shared', amount: 180 },
    { name: 'Date night', kind: 'shared', amount: 50 },
    { name: 'Personal', kind: 'separate', amount: 125 },
    { name: 'Giving', kind: 'separate', amount: 500 },
  ];

  const S = { user: null, member: null, household: null, categories: [], allowances: [], balances: [] };

  /* ---------- Helpers ---------- */

  const ok = ({ data, error }) => { if (error) throw error; return data; };

  const money = n => {
    const v = Math.round(Number(n) * 100) / 100;
    return new Intl.NumberFormat('en-US', {
      style: 'currency', currency: 'USD',
      minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2,
    }).format(v);
  };

  const pad = n => String(n).padStart(2, '0');
  const monthStart = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  const monthLabel = (d = new Date()) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  let uid = 0;
  const nextId = p => `${p}-${++uid}`;

  // Build DOM without innerHTML, so names people type are never treated as markup.
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') Object.assign(el.style, v);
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

  const svg = path => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', path);
    s.append(p);
    return s;
  };

  function show(...nodes) {
    main.replaceChildren(...nodes);
    const h1 = main.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }

  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3200);
  }

  function friendly(err) {
    const m = (err && (err.message || err.error_description)) || String(err || '');
    if (/invalid login credentials/i.test(m)) return "That email and password don't match. Try again.";
    if (/email not confirmed/i.test(m)) return 'This email address hasn’t been confirmed yet.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
    if (/already belong/i.test(m)) return 'You already belong to a household.';
    if (/duplicate key|unique/i.test(m)) return 'Two categories have the same name. Give each one its own name.';
    return m || 'Something went wrong. Try again.';
  }

  // Parse "$1,250.50" or "450" to a number with cents, or NaN.
  function parseAmount(text) {
    const t = String(text).replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
    return Math.round(parseFloat(t) * 100) / 100;
  }

  /* ---------- Data ---------- */

  async function load() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return renderSignIn();
    S.user = session.user;

    const members = ok(await sb.from('members')
      .select('id, household_id, display_name, role')
      .eq('user_id', S.user.id));
    S.member = members[0] || null;
    if (!S.member) return renderSetup();

    const [households, categories, allowances] = (await Promise.all([
      sb.from('households').select('id, name').eq('id', S.member.household_id),
      sb.from('categories').select('id, name, kind, sort_order, archived').order('sort_order'),
      sb.from('allowances').select('category_id, member_id, amount, effective_from').order('effective_from'),
    ])).map(ok);
    S.household = households[0] || null;
    S.categories = categories.filter(c => !c.archived);
    S.allowances = allowances;
    if (!S.categories.length) return renderSetup();

    S.balances = ok(await sb.rpc('get_balances', { p_through: todayIso() }));
    renderHome();
  }

  // This month's row from get_balances for a category, as this person sees it.
  function balanceFor(cat) {
    const month = monthStart();
    return S.balances.find(b =>
      b.category_id === cat.id &&
      b.month === month &&
      (cat.kind === 'shared' ? b.member_id == null : b.member_id === S.member.id));
  }

  /* ---------- Sign in ---------- */

  function renderSignIn() {
    const emailId = nextId('email');
    const pwId = nextId('pw');
    const errId = nextId('err');
    const err = h('p', { class: 'error', id: errId, role: 'alert' });
    const email = h('input', { type: 'email', id: emailId, name: 'email', autocomplete: 'username', required: true, 'aria-describedby': errId });
    const pw = h('input', { type: 'password', id: pwId, name: 'password', autocomplete: 'current-password', required: true, 'aria-describedby': errId });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in');

    const form = h('form', { class: 'card stack', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      err.textContent = '';
      email.removeAttribute('aria-invalid');
      pw.removeAttribute('aria-invalid');
      if (!email.value.trim() || !pw.value) {
        err.textContent = 'Enter your email and password.';
        (email.value.trim() ? pw : email).setAttribute('aria-invalid', 'true');
        (email.value.trim() ? pw : email).focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        ok(await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value }));
        await load();
      } catch (ex) {
        err.textContent = friendly(ex);
        btn.disabled = false;
        btn.textContent = 'Sign in';
        pw.focus();
      }
    } },
      h('div', { class: 'field' }, h('label', { for: emailId }, 'Email'), email),
      h('div', { class: 'field' }, h('label', { for: pwId }, 'Password'), pw),
      err,
      btn,
    );

    show(h('div', { class: 'signin stack-lg' },
      h('div', { class: 'stack' },
        h('div', { class: 'brand-row' }, h('div', { class: 'brand-mark', 'aria-hidden': 'true' }, '$'), h('h1', {}, 'Budget')),
        h('p', { class: 'muted' }, 'Sign in with your House Menu account.'),
      ),
      form,
    ));
  }

  /* ---------- Setup: household and starting categories ---------- */

  async function suggestedName() {
    // The recipe site already knows your name; use it if it's there.
    try {
      const { data } = await sb.schema('public').from('members').select('name').eq('user_id', S.user.id).maybeSingle();
      if (data && data.name) return data.name;
    } catch (_) { /* fall back below */ }
    const local = (S.user.email || '').split('@')[0].split(/[._-]/)[0];
    return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
  }

  async function renderSetup() {
    const needsHousehold = !S.member;
    const name = needsHousehold ? await suggestedName() : S.member.display_name;

    const hhId = nextId('hh');
    const nmId = nextId('nm');
    const err = h('div', { class: 'error', role: 'alert' });
    const hhInput = h('input', { type: 'text', id: hhId, value: 'Our household', autocomplete: 'off', maxlength: 60 });
    const nmInput = h('input', { type: 'text', id: nmId, value: name, autocomplete: 'given-name', maxlength: 40 });

    const list = h('ul', { class: 'cat-rows', 'aria-label': 'Starting categories' });
    const rows = [];

    function addRow(c = { name: '', kind: 'shared', amount: '' }, focus = false) {
      const n = nextId('cat');
      const nameIn = h('input', { type: 'text', id: `${n}-name`, value: c.name, maxlength: 40, autocomplete: 'off' });
      const amtIn = h('input', { type: 'text', id: `${n}-amt`, value: c.amount === '' ? '' : String(c.amount), inputmode: 'decimal', autocomplete: 'off' });
      const kindName = `${n}-kind`;
      const radio = (value, label) => h('label', {},
        h('input', { type: 'radio', name: kindName, value, checked: c.kind === value }),
        h('span', {}, label));
      const row = { nameIn, amtIn, kind: () => (li.querySelector(`input[name="${kindName}"]:checked`) || {}).value || 'shared' };
      const li = h('li', { class: 'cat-row' },
        h('div', { class: 'field c-name' }, h('label', { for: nameIn.id }, 'Category'), nameIn),
        h('div', { class: 'field c-amount' }, h('label', { for: amtIn.id }, 'Per month'),
          h('div', { class: 'money-input' }, h('span', { 'aria-hidden': 'true' }, '$'), amtIn)),
        h('button', { class: 'icon-btn c-remove', type: 'button', 'aria-label': `Remove ${c.name || 'this category'}`, onclick: () => {
          if (rows.length === 1) { toast('Keep at least one category.'); return; }
          rows.splice(rows.indexOf(row), 1);
          li.remove();
          addBtn.focus();
        } }, svg('M6 6l12 12M18 6L6 18')),
        h('fieldset', { class: 'c-kind' },
          h('legend', { class: 'vh' }, `Who it's for`),
          h('div', { class: 'seg' }, radio('shared', 'Shared'), radio('separate', 'Separate'))),
      );
      nameIn.addEventListener('input', () => li.querySelector('.c-remove').setAttribute('aria-label', `Remove ${nameIn.value.trim() || 'this category'}`));
      rows.push(row);
      list.append(li);
      if (focus) nameIn.focus();
    }

    STARTERS.forEach(c => addRow(c));
    const addBtn = h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => addRow(undefined, true) }, '+ Add a category');
    const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create my budget');

    const form = h('form', { class: 'stack-lg', novalidate: true, onsubmit: async e => {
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

      if (problems.length) {
        err.append(h('p', {}, problems.length === 1 ? 'One thing to fix:' : `${problems.length} things to fix:`),
          h('ul', {}, problems.map(p => h('li', {}, p.msg))));
        problems[0].el.focus();
        return;
      }

      submit.disabled = true;
      submit.textContent = 'Creating your budget…';
      try {
        await createBudget(needsHousehold ? hhInput.value.trim() : null, needsHousehold ? nmInput.value.trim() : null, cats);
        toast('Budget created');
        await load();
      } catch (ex) {
        err.append(h('p', {}, friendly(ex)));
        submit.disabled = false;
        submit.textContent = 'Create my budget';
      }
    } },
      h('div', { class: 'stack' },
        h('p', { class: 'eyebrow' }, 'Welcome'),
        h('h1', {}, 'Set up your budget'),
        h('p', { class: 'muted' }, 'Here are your starting categories. You can change any of them later.'),
      ),
      needsHousehold && h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', { for: nmId }, 'Your name'), nmInput),
        h('div', { class: 'field' }, h('label', { for: hhId }, 'Household name'), hhInput,
          h('p', { class: 'hint' }, 'People you invite later join this household.')),
      ),
      h('section', { class: 'stack', 'aria-labelledby': 'cats-h' },
        h('h2', { id: 'cats-h' }, 'Categories'),
        h('p', { class: 'hint' }, 'Shared: one budget for the whole household. Separate: each person has their own amount. Yours is the one you enter here.'),
        list,
        addBtn,
      ),
      err,
      submit,
    );

    show(form);
  }

  async function createBudget(householdName, displayName, cats) {
    if (!S.member) {
      ok(await sb.rpc('create_household', { p_household_name: householdName, p_display_name: displayName }));
      const members = ok(await sb.from('members').select('id, household_id, display_name, role').eq('user_id', S.user.id));
      S.member = members[0];
    }
    const hid = S.member.household_id;
    const inserted = ok(await sb.from('categories')
      .insert(cats.map(c => ({ household_id: hid, name: c.name, kind: c.kind, sort_order: c.sort_order })))
      .select('id, name, kind'));
    const byName = new Map(cats.map(c => [c.name, c]));
    const rows = inserted.map(c => ({
      household_id: hid,
      category_id: c.id,
      member_id: c.kind === 'separate' ? S.member.id : null,
      amount: byName.get(c.name).amount,
      effective_from: monthStart(),
    }));
    try {
      ok(await sb.from('allowances').insert(rows));
    } catch (ex) {
      // Don't leave categories without amounts behind; the next try starts clean.
      await sb.from('categories').delete().in('id', inserted.map(c => c.id));
      throw ex;
    }
  }

  /* ---------- Home ---------- */

  function statusText(b) {
    const alw = Number(b.allowance_left), res = Number(b.reserves_left), short = Number(b.shortfall);
    if (short > 0 && alw > 0) return `${money(alw)} left this month · ${money(short)} to repay`;
    if (short > 0) return `Allowance used · ${money(short)} short`;
    if (alw === 0) return `Allowance used · ${money(res)} left in reserves`;
    if (res > 0) return `${money(alw)} left this month · ${money(res)} in reserves`;
    return `${money(alw)} left this month`;
  }

  function bar(b) {
    const alw = Number(b.allowance_left), res = Number(b.reserves_left), short = Number(b.shortfall);
    const scale = Number(b.allowance) + Math.abs(Number(b.reserves_start));
    const pct = v => `${scale > 0 ? (v / scale) * 100 : 0}%`;
    const parts = [];
    if (res > 0) parts.push(h('i', { class: 'b-res', style: { width: pct(res) } }));
    if (short > 0) parts.push(h('i', { class: 'b-short', style: { width: pct(short) } }));
    if (alw > 0) parts.push(h('i', { class: 'b-alw', style: { width: pct(alw) } }));
    return h('div', { class: 'bar', 'aria-hidden': 'true' }, parts);
  }

  function renderHome() {
    const mine = S.categories;
    let monthly = 0, left = 0;
    const items = mine.map(cat => {
      const b = balanceFor(cat) || { allowance: 0, spent: 0, reserves_start: 0, allowance_left: 0, reserves_left: 0, shortfall: 0 };
      monthly += Number(b.allowance);
      left += Number(b.allowance_left);
      const short = Number(b.shortfall) > 0;
      return h('li', { class: 'card cat' },
        h('div', { class: 'cat-top' },
          h('h2', { class: 'cat-name' }, cat.name, h('span', { class: 'tag' }, cat.kind === 'shared' ? 'Shared' : 'Separate')),
          h('span', { class: 'cat-per' }, `${money(b.allowance)}/mo`)),
        bar(b),
        h('p', { class: `cat-status${short ? ' is-short' : ''}` }, statusText(b)),
      );
    });

    show(h('div', { class: 'stack-lg' },
      h('div', { class: 'home-head' },
        h('div', { class: 'stack' },
          h('p', { class: 'eyebrow' }, S.household ? S.household.name : 'Your budget'),
          h('h1', {}, monthLabel())),
      ),
      h('div', { class: 'summary' },
        h('div', { class: 'card' }, h('p', { class: 'small muted' }, 'Left this month'), h('p', { class: 'num' }, money(left))),
        h('div', { class: 'card' }, h('p', { class: 'small muted' }, 'Monthly budget'), h('p', { class: 'num' }, money(monthly))),
      ),
      h('section', { 'aria-label': 'Categories' }, h('ul', { class: 'cats' }, items)),
      h('p', { class: 'note' }, 'Adding purchases comes next.'),
      h('div', { class: 'foot' },
        h('p', { class: 'small muted' }, `Signed in as ${S.member.display_name}`),
        h('button', { class: 'btn-link', type: 'button', onclick: async () => {
          await sb.auth.signOut();
          Object.assign(S, { user: null, member: null, household: null, categories: [], allowances: [], balances: [] });
          renderSignIn();
        } }, 'Sign out'),
      ),
    ));
  }

  /* ---------- Start ---------- */

  sb.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT' && S.user) {
      Object.assign(S, { user: null, member: null, household: null, categories: [], allowances: [], balances: [] });
      renderSignIn();
    }
  });

  load().catch(ex => {
    show(h('div', { class: 'boot' },
      h('h1', { class: 'boot-t' }, 'Budget'),
      h('p', { class: 'error' }, friendly(ex)),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => location.reload() }, 'Try again')));
  });
})();
