/* UrjaSetu front end: a small hash-routed single page app. */
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
let user = null;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const num = n => Math.round(n).toLocaleString('en-IN');
const rupee = n => (n < 0 ? '−₹' : '₹') + num(Math.abs(n));
const monthName = m => new Date(m + '-02').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
const dayName = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const C1 = 'var(--s1)', C2 = 'var(--s2)';

async function api(path, body) {
  const res = await fetch('/api/' + path, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({ error: 'Server error.' }));
  if (!res.ok) {
    if (res.status === 401 && path !== 'login') { user = null; drawNav(); location.hash = '#/login'; }
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}

let toastTimer;
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3200);
}

/* Submit a form as JSON, then redraw the page. */
function onForm(sel, path, done, extra) {
  const form = $(sel);
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button', form);
    btn.disabled = true;
    try {
      await api(path, { ...Object.fromEntries(new FormData(form)), ...extra });
      toast(done);
      await render();
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });
}

function onClick(attr, fn) {
  app.querySelectorAll(`[data-${attr}]`).forEach(b => b.addEventListener('click', async () => {
    try { await fn(b.dataset[attr]); } catch (err) { toast(err.message, true); }
  }));
}

const stat = (value, label, unit = '') =>
  `<div class="card stat"><div class="big">${value} <small>${unit}</small></div><div class="muted">${label}</div></div>`;

const head = (eyebrow, title, lead) =>
  `<section><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="lead">${lead}</p></section>`;

/* ------------------------------------------------------------------ Home */
const SCENE = `<svg class="scene" viewBox="0 0 520 400" role="img" aria-label="A neighbourhood powered by solar panels and a wind turbine">
 <rect width="520" height="400" fill="#dcedf2"/>
 <circle class="glow" cx="105" cy="85" r="62" fill="#f2a900" opacity=".28"/><circle cx="105" cy="85" r="40" fill="#f2a900"/>
 <path d="M0 270Q130 200 270 255T520 230V400H0Z" fill="#9fcca9"/><path d="M0 315Q170 265 330 305T520 295V400H0Z" fill="#3f8f64"/>
 <path d="M427 150L421 290H439L433 150Z" fill="#fff"/>
 <g class="blades" fill="#fff" stroke="#cdd9d4"><path d="M430 150L424 78Q432 66 437 80Z"/><path d="M430 150L495 181Q500 195 486 192Z"/><path d="M430 150L371 192Q357 194 366 182Z"/></g>
 <circle cx="430" cy="150" r="7" fill="#0f4c3a"/>
 <g><path d="M70 265h110v75H70Z" fill="#fdf6e3"/><path d="M58 268L125 212L192 268Z" fill="#b8533b"/>
    <path d="M128 222L180 265L158 265L112 228Z" fill="#17466b" stroke="#9cc3e6"/><rect x="112" y="298" width="24" height="42" fill="#0f4c3a"/><rect x="84" y="285" width="20" height="18" fill="#f2c14e"/></g>
 <g><path d="M232 245h125v100H232Z" fill="#fff"/><path d="M224 245h141v-12H224Z" fill="#0f4c3a"/>
    <path d="M238 232l12-26h30l-12 26ZM276 232l12-26h30l-12 26ZM314 232l12-26h30l-12 26Z" fill="#17466b" stroke="#9cc3e6" stroke-width="2"/>
    <g fill="#f2c14e"><rect x="248" y="262" width="20" height="20"/><rect x="284" y="262" width="20" height="20"/><rect x="320" y="262" width="20" height="20"/><rect x="248" y="298" width="20" height="20"/><rect x="320" y="298" width="20" height="20"/></g></g>
 <path class="flow" d="M125 345V366H430V292M294 345V366" fill="none" stroke="#ffe08a" stroke-width="3"/>
</svg>`;

async function home() {
  const c = await api('community');
  const s = c.stats;
  return {
    html: `
    <section class="hero"><div>
      <div class="eyebrow">Community renewable energy portal</div>
      <h1>Power your neighbourhood with what it already has.</h1>
      <p class="lead">Understand renewable energy, see what your community generates and uses, and take the next step together.</p>
      <a class="btn" href="#/planner">Estimate my solar savings</a> <a class="btn ghost" href="#/community">See our community</a>
    </div>${SCENE}</section>
    <section><div class="grid">
      ${stat(s.capacity, 'Installed community capacity', 'kW')}
      ${stat(num(s.generated), 'Clean energy generated, last 12 months', 'kWh')}
      ${stat(s.share + '%', 'Of recorded household use matched by community generation')}
      ${stat(s.co2_t, 'Estimated emissions avoided', 't CO₂')}
    </div></section>
    <section class="grid two">
      <div class="card"><div class="eyebrow">The problem</div><h2>Energy is invisible until the bill arrives.</h2>
        <p>Households rarely know how they compare, whether rooftop solar would pay back, or whether the shared panels are still working. A dusty array can lose output for months without anyone noticing.</p></div>
      <div class="card"><div class="eyebrow">Our answer</div><h2>One bridge from awareness to action.</h2>
        <p>UrjaSetu joins learning, household tracking, solar planning and community asset management. It compares each plant with its expected seasonal output and flags the ones that fall behind.</p></div>
    </section>
    <section class="band"><div class="eyebrow" style="color:var(--sun)">How it works</div><h2>Four steps, in order</h2>
      <div class="steps">
        <a href="#/learn"><h3>Learn</h3><span class="muted">Sources, myths and a short quiz.</span></a>
        <a href="#/energy"><h3>Measure</h3><span class="muted">Log bills and compare fairly.</span></a>
        <a href="#/planner"><h3>Plan</h3><span class="muted">Size, cost, subsidy and payback.</span></a>
        <a href="#/community"><h3>Act together</h3><span class="muted">Pledge, attend, report faults.</span></a>
      </div></section>`
  };
}

/* ------------------------------------------------------------------ Learn */
const SOURCES = [
  ['☀️', 'Solar PV', 'Panels turn sunlight directly into electricity.', 'Rooftops, street lights, water pumps', 'About 10 m² of shadow-free roof per kW', 'Output drops with shade and dust; no generation at night.'],
  ['🌬️', 'Small wind', 'Rotating blades drive a generator.', 'Open, elevated, consistently windy sites', 'Needs a site wind survey first', 'Turbulence between buildings sharply reduces output.'],
  ['♻️', 'Biogas', 'Microbes digest wet waste without oxygen and release methane.', 'Cooking fuel and small generators', 'Needs daily, well-segregated organic waste', 'Gas is flammable: ventilation and leak checks matter.'],
  ['💧', 'Micro-hydro', 'Flowing water spins a small turbine.', 'Hill villages with year-round streams', 'Needs reliable flow and height drop', 'Seasonal streams and permissions limit where it works.'],
];
const MYTHS = [
  ['Solar panels do not work on cloudy days.', 'They still generate from diffused light, though noticeably less than in clear sun.'],
  ['Rooftop solar keeps my house running in a power cut.', 'A standard grid-tied system shuts off in a cut to protect line workers. Backup needs a hybrid inverter and battery.'],
  ['Panels need constant expensive servicing.', 'They have no moving parts. Cleaning and an annual electrical check are the main tasks.'],
  ['Renewables only make sense for large users.', 'Smaller systems and shared community plants can serve modest households too.'],
];

async function learn() {
  const { questions } = await api('quiz');
  return {
    html: `${head('Awareness', 'Learn the basics', 'Know what each source can and cannot do before spending money on it.')}
    <section class="grid">${SOURCES.map(([i, n, how, use, need, limit]) => `
      <article class="card lift"><div style="font-size:2rem">${i}</div><h3>${n}</h3><p>${how}</p>
      <p class="muted"><b>Best for:</b> ${use}<br><b>Needs:</b> ${need}<br><b>Watch out:</b> ${limit}</p></article>`).join('')}</section>
    <section class="grid two">
      <div><h2>Myth or fact?</h2>${MYTHS.map(([m, f]) => `<details class="card" style="margin-bottom:10px"><summary>“${m}”</summary><p style="margin-top:10px">${f}</p></details>`).join('')}</div>
      <form class="card" id="quiz"><h2>Test yourself</h2>
        ${questions.map((q, i) => `<fieldset style="border:0;padding:0;margin:0 0 18px"><legend><b>${i + 1}. ${esc(q.q)}</b></legend>
          ${q.options.map((o, j) => `<label style="font-weight:400;margin:4px 0"><input type="radio" name="q${i}" value="${j}" required>${esc(o)}</label>`).join('')}
          <div id="why${i}" class="muted"></div></fieldset>`).join('')}
        <button>Check my answers</button> <strong id="score" aria-live="polite"></strong>
      </form>
    </section>`,
    bind() {
      $('#quiz').addEventListener('submit', async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        try {
          const r = await api('quiz', { answers: questions.map((_, i) => Number(f.get('q' + i))) });
          r.result.forEach((x, i) => {
            $('#why' + i).innerHTML = `<span class="tag ${x.right ? 'good' : 'bad'}">${x.right ? '✓ Correct' : '✗ Answer: ' + esc(questions[i].options[x.correct])}</span> ${esc(x.why)}`;
          });
          $('#score').textContent = ` You scored ${r.score} of ${r.total}.`;
        } catch (err) { toast(err.message, true); }
      });
    }
  };
}

/* ------------------------------------------------------------------ Solar planner */
const ASSUME = { yield: 1450, area: 10, costSmall: 55000, costLarge: 50000, exportRate: 3, degrade: .005, rise: .03, co2: .71, life: 25 };

function solarPlan({ bill, tariff, roof }) {
  const units = bill / tariff;                                   // monthly consumption
  const needed = units * 12 / ASSUME.yield;
  const roofMax = Math.floor(roof / ASSUME.area * 2) / 2;
  const kw = Math.min(Math.max(1, Math.ceil(needed * 2) / 2), roofMax);
  if (kw < 1) return null;
  const cost = kw * (kw <= 3 ? ASSUME.costSmall : ASSUME.costLarge);
  // PM Surya Ghar: Muft Bijli Yojana: ₹30,000/kW for first 2 kW, ₹18,000 for the 3rd, max ₹78,000
  const subsidy = Math.min(78000, Math.min(kw, 2) * 30000 + Math.max(0, Math.min(kw, 3) - 2) * 18000);
  const net = cost - subsidy;
  let total = -net, payback = null, first = 0;
  const years = [];
  for (let y = 1; y <= ASSUME.life; y++) {
    const gen = kw * ASSUME.yield * Math.pow(1 - ASSUME.degrade, y - 1);
    const self = Math.min(gen, units * 12);
    const saved = self * tariff * Math.pow(1 + ASSUME.rise, y - 1) + (gen - self) * ASSUME.exportRate;
    if (y === 1) first = saved;
    if (total < 0 && total + saved >= 0) payback = y - 1 + (-total / saved);
    total += saved;
    years.push({ label: 'Y' + y, balance: Math.round(total) });
  }
  const gen = kw * ASSUME.yield;
  return { units, needed, kw, cost, subsidy, net, first, payback, years, gen, limited: needed > roofMax, co2: gen * ASSUME.co2 / 1000 };
}

function planner() {
  return {
    html: `${head('Plan', 'Solar Planner', 'Move the sliders to see what a rooftop system could mean for your home.')}
    <section class="grid two">
      <form class="card" id="plan">
        <label>Average monthly electricity bill: <output id="o-bill"></output><input type="range" name="bill" min="500" max="15000" step="100" value="2500"></label>
        <label>Tariff per unit: <output id="o-tariff"></output><input type="range" name="tariff" min="4" max="12" step="0.5" value="7.5"></label>
        <label>Shadow-free roof area: <output id="o-roof"></output><input type="range" name="roof" min="10" max="150" step="5" value="40"></label>
        <details><summary>Assumptions used</summary><p class="muted" style="margin-top:8px">${num(ASSUME.yield)} kWh per kW per year; ${ASSUME.area} m² per kW; ₹${num(ASSUME.costSmall)}/kW up to 3 kW and ₹${num(ASSUME.costLarge)}/kW above; PM Surya Ghar residential subsidy; exports credited at ₹${ASSUME.exportRate}/unit; panels lose 0.5% a year; tariff rises 3% a year; ${ASSUME.co2} kg CO₂ per kWh. Check current rates with your DISCOM and an empanelled vendor before buying.</p></details>
      </form>
      <div id="result" aria-live="polite"></div>
    </section><div id="plan-chart"></div>`,
    bind() {
      const form = $('#plan');
      const update = () => {
        const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, Number(x)]));
        $('#o-bill').textContent = rupee(v.bill);
        $('#o-tariff').textContent = '₹' + v.tariff;
        $('#o-roof').textContent = v.roof + ' m²';
        const p = solarPlan(v);
        if (!p) { $('#result').innerHTML = '<div class="alert">This roof is too small for a 1 kW system. Consider joining a shared community array.</div>'; $('#plan-chart').innerHTML = ''; return; }
        $('#result').innerHTML = `<div class="card"><div class="eyebrow">Recommended system</div><div class="stat"><div class="big">${p.kw} <small>kW</small></div></div>
          <p class="muted">You use about ${num(p.units)} units a month. This system makes about ${num(p.gen / 12)}.</p>
          ${p.limited ? '<div class="alert">Roof area limits the size below your full demand.</div>' : ''}
          <table><tr><td>Estimated installed cost</td><td>${rupee(p.cost)}</td></tr>
          <tr><td>Central subsidy (if eligible)</td><td>− ${rupee(p.subsidy)}</td></tr>
          <tr><th>Your net cost</th><th>${rupee(p.net)}</th></tr>
          <tr><td>First-year benefit</td><td>${rupee(p.first)}</td></tr>
          <tr><td>Payback period</td><td>${p.payback ? p.payback.toFixed(1) + ' years' : 'Beyond 25 years'}</td></tr>
          <tr><td>CO₂ avoided each year</td><td>${p.co2.toFixed(1)} tonnes</td></tr></table></div>`;
        $('#plan-chart').innerHTML = `<section class="card"><h3>Cumulative money position over 25 years (₹)</h3><p class="muted">Below zero you are still recovering the investment.</p>
          ${columnChart({ data: p.years, series: [{ key: 'balance', name: 'Net position', color: C1 }], unit: '₹', title: '25 year net position', width: 1060, height: 260 })}</section>`;
      };
      form.addEventListener('input', update);
      update();
    }
  };
}

/* ------------------------------------------------------------------ My energy */
async function energy() {
  const d = await api('my');
  const last = d.readings.at(-1);
  const now = new Date(), thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    html: `${head('Measure', `My Energy · ${esc(user.house)}`, `Hello ${esc(user.name.split(' ')[0])}. Track your use, compare it fairly and make promises you can keep.`)}
    <section class="grid">
      ${stat(last ? num(last.units) : '—', last ? 'Used in ' + monthName(last.month) : 'No bills yet', 'units')}
      ${stat(d.points, 'Green points from pledges')}
      ${stat(num(d.pledged_kwh), 'Estimated yearly saving pledged', 'kWh')}
      ${stat(d.quiz_best ?? '—', 'Best quiz score', d.quiz_best == null ? '' : '/ 5')}
    </section>
    <section>${d.tips.map(t => `<div class="alert">💡 ${esc(t)}</div>`).join('')}</section>
    <section class="grid two">
      <div class="card"><h3>Your use vs community average</h3>${columnChart({
        data: d.readings.map(r => ({ label: monthName(r.month), you: r.units, avg: r.average })),
        series: [{ key: 'you', name: 'You', color: C1 }, { key: 'avg', name: 'Community average', color: C2 }], unit: 'units', title: 'Monthly use compared' })}</div>
      <form class="card" id="reading"><h3>Add or correct a bill</h3>
        <label>Month<input type="month" name="month" max="${thisMonth}" value="${thisMonth}" required></label>
        <div class="row"><label>Units (kWh)<input type="number" name="units" min="0" step="any" required></label>
        <label>Amount (₹)<input type="number" name="bill" min="0" step="any" required></label></div>
        <button>Save reading</button><p class="muted">Saving the same month again replaces it.</p></form>
    </section>
    <section><h2>My pledges</h2><div class="grid">${d.pledges.map(p => `
      <article class="card lift"><div class="between"><span class="tag">${p.points} points</span>${p.taken ? '<span class="tag good">✓ Pledged</span>' : ''}</div>
      <h3 style="margin-top:12px">${esc(p.title)}</h3><p class="muted">${esc(p.detail)}</p>
      <button class="small ${p.taken ? 'ghost' : ''}" data-pledge="${p.id}">${p.taken ? 'Withdraw' : 'I pledge'}</button></article>`).join('')}</div></section>`,
    bind() {
      onForm('#reading', 'reading', 'Reading saved');
      onClick('pledge', async id => { await api('pledge', { id }); await render(); });
    }
  };
}

/* ------------------------------------------------------------------ Community */
async function community() {
  const c = await api('community');
  const s = c.stats;
  const flagged = c.assets.filter(a => a.health === 'Needs attention');
  return {
    html: `${head('Act together', 'Our Community', 'What we generate, what we use, and which equipment needs a hand.')}
    <section class="grid">
      ${stat(num(s.generated), 'Generated in 12 months', 'kWh')}${stat(num(s.consumed), 'Recorded household use', 'kWh')}
      ${stat(s.share + '%', 'Renewable match')}${stat(s.households, 'Households registered')}
    </section>
    ${flagged.length ? `<section>${flagged.map(a => `<div class="alert"><b>⚠ ${esc(a.name)} is under-performing.</b> It produced ${num(a.latest)} kWh in ${monthName(a.month)}, only ${Math.round(a.ratio * 100)}% of the ${num(a.expected)} kWh expected for that season.
      ${a.open_tickets ? 'A ticket is already open.' : `<a href="#/support/${a.id}">Report it →</a>`}</div>`).join('')}</section>` : ''}
    <section class="card"><h3>Generation and household use by month</h3>${columnChart({
      data: c.monthly.map(m => ({ label: monthName(m.month), g: m.generated, u: m.consumed })),
      series: [{ key: 'g', name: 'Generated', color: C2 }, { key: 'u', name: 'Used', color: C1 }], unit: 'kWh', title: 'Community energy', width: 1060, height: 270 })}</section>
    <section><h2>Shared energy assets</h2><p class="muted">Health = latest month's output ÷ expected seasonal output. Below 75% is flagged.</p><div class="grid">
      ${c.assets.map(a => `<article class="card lift"><div class="between"><span class="tag">${esc(a.type)} · ${a.capacity} kW</span>
        <span class="tag ${a.health === 'Healthy' ? 'good' : a.health === 'No data' ? '' : 'warn'}">${a.health === 'Healthy' ? '✓' : '⚠'} ${a.health}</span></div>
        <h3 style="margin-top:12px">${esc(a.name)}</h3><p class="muted">${esc(a.location)}</p>
        ${a.ratio == null ? '<p class="muted">No generation logged yet.</p>' : `<div class="bar"><i class="${a.ratio < .75 ? 'low' : ''}" style="width:${Math.min(100, a.ratio * 100)}%"></i></div>
        <p class="muted">${Math.round(a.ratio * 100)}% of expected · ${num(a.total)} kWh in 12 months</p>`}</article>`).join('')}
    </div></section>
    <section class="grid two">
      <div><h2>Upcoming events</h2>${c.events.map(e => `<div class="card" style="margin-bottom:12px"><div class="between"><span class="tag">${dayName(e.day)}</span><span class="muted">${e.going} going</span></div>
        <h3 style="margin-top:10px">${esc(e.title)}</h3><p class="muted">${esc(e.venue)} — ${esc(e.detail)}</p>
        ${user ? `<button class="small ${e.joined ? 'ghost' : ''}" data-rsvp="${e.id}">${e.joined ? 'Cancel my RSVP' : 'I will attend'}</button>` : '<a class="btn small ghost" href="#/login">Sign in to RSVP</a>'}</div>`).join('') || '<p class="muted">No events scheduled.</p>'}</div>
      <div class="card"><h2>Green leaderboard</h2><div class="scroll"><table><tr><th>#</th><th>Resident</th><th>Pledges</th><th>Points</th></tr>
        ${c.leaders.map((l, i) => `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${esc(l.name)}<div class="muted">${esc(l.house)}</div></td><td>${l.pledges}</td><td><b>${l.points}</b></td></tr>`).join('')}</table></div></div>
    </section>`,
    bind() { onClick('rsvp', async id => { await api('rsvp', { id }); await render(); }); }
  };
}

/* ------------------------------------------------------------------ Support (tickets) */
const statusTag = s => `<span class="tag ${s === 'Resolved' ? 'good' : s === 'Open' ? 'bad' : 'warn'}">${s}</span>`;

async function support(assetId) {
  const d = await api('tickets');
  const admin = user.role === 'admin';
  return {
    html: `${head('Maintain', admin ? 'All fault tickets' : 'Report a fault', admin ? 'Update status and leave a note the reporter can see.' : 'Spotted damage, dust or a strange noise? Tell the committee and follow progress.')}
    <section class="grid two">
      <form class="card" id="ticket"><h3>New ticket</h3>
        <label>Equipment<select name="asset_id"><option value="">Other / my own system</option>${d.assets.map(a => `<option value="${a.id}" ${String(a.id) === assetId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label>Short title<input name="title" maxlength="90" required></label>
        <label>What did you see?<textarea name="detail" rows="3" maxlength="600" required></textarea></label>
        <label>Priority<select name="priority"><option>Low</option><option selected>Medium</option><option>High</option></select></label>
        <button>Submit ticket</button></form>
      <div>${d.tickets.map(t => `<article class="card" style="margin-bottom:12px"><div class="between">${statusTag(t.status)}<span class="muted">#${t.id} · ${t.priority} priority · ${dayName(t.created)}</span></div>
        <h3 style="margin-top:10px">${esc(t.title)}</h3><p>${esc(t.detail)}</p><p class="muted">${esc(t.asset || 'Other equipment')} · ${esc(t.reporter)} (${esc(t.house)})${t.note ? '<br><b>Committee note:</b> ' + esc(t.note) : ''}</p>
        ${admin ? `<form class="row update" data-id="${t.id}"><select name="status" aria-label="Status">${['Open', 'In progress', 'Resolved'].map(s => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <input name="note" aria-label="Note" placeholder="Note to reporter" maxlength="300" value="${esc(t.note)}"><button class="small">Update</button></form>` : ''}</article>`).join('') || '<p class="muted">No tickets yet.</p>'}</div>
    </section>`,
    bind() {
      onForm('#ticket', 'ticket', 'Ticket submitted');
      app.querySelectorAll('form.update').forEach(f => {
        f.id = 'u' + f.dataset.id;
        onForm('#' + f.id, 'ticket/update', 'Ticket updated', { id: f.dataset.id });
      });
    }
  };
}

/* ------------------------------------------------------------------ Admin */
async function admin() {
  const [c, r] = await Promise.all([api('community'), api('residents')]);
  const now = new Date(), month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const today = `${month}-${String(now.getDate()).padStart(2, '0')}`;
  return {
    html: `${head('Manage', 'Committee desk', 'Keep generation records, assets and events up to date.')}
    <section class="grid">
      <form class="card" id="gen"><h3>Log monthly generation</h3>
        <label>Asset<select name="asset_id">${c.assets.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
        <label>Month<input type="month" name="month" max="${month}" value="${c.monthly.at(-1).month}" required></label>
        <label>Energy generated (kWh)<input type="number" name="kwh" min="0" step="any" required></label><button>Save</button></form>
      <form class="card" id="asset"><h3>Register an asset</h3>
        <label>Name<input name="name" maxlength="120" required></label>
        <label>Type<select name="type"><option>Solar</option><option>Wind</option><option>Biogas</option></select></label>
        <label>Location<input name="location" maxlength="120" required></label>
        <label>Capacity (kW)<input type="number" name="capacity" min="0.1" step="0.1" required></label><button>Add asset</button></form>
      <form class="card" id="event"><h3>Announce an event</h3>
        <label>Title<input name="title" maxlength="120" required></label>
        <label>Date<input type="date" name="day" min="${today}" required></label>
        <label>Venue<input name="venue" maxlength="120" required></label>
        <label>Details<textarea name="detail" rows="2" maxlength="300" required></textarea></label><button>Publish</button></form>
    </section>
    <section class="card"><h2>Residents</h2><div class="scroll"><table><tr><th>House</th><th>Name</th><th>Email</th><th>Bills logged</th><th>Pledges</th></tr>
      ${r.residents.map(u => `<tr><td>${esc(u.house)}</td><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${u.bills}</td><td>${u.pledges}</td></tr>`).join('')}</table></div></section>`,
    bind() {
      onForm('#gen', 'generation', 'Generation saved');
      onForm('#asset', 'asset', 'Asset registered');
      onForm('#event', 'event', 'Event published');
    }
  };
}

/* ------------------------------------------------------------------ Sign in */
function login(mode) {
  const reg = mode === 'register';
  return {
    html: `<div class="auth card"><h2>${reg ? 'Join your community' : 'Welcome back'}</h2>
      <form id="auth">
        ${reg ? '<label>Full name<input name="name" maxlength="60" autocomplete="name" required></label><label>House / flat number<input name="house" maxlength="20" required></label>' : ''}
        <label>Email<input type="email" name="email" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="${reg ? 'new-password' : 'current-password'}" ${reg ? 'minlength="8"' : ''} required></label>
        <button>${reg ? 'Create account' : 'Sign in'}</button>
      </form>
      <p style="margin-top:14px">${reg ? '<a href="#/login">I already have an account</a>' : '<a href="#/login/register">Create a resident account</a>'}</p>
      ${reg ? '' : `<div class="alert"><b>Demo accounts</b><br>
        <button class="small ghost" data-demo="aisha@urjasetu.local|Resident@123">Fill resident</button>
        <button class="small ghost" data-demo="admin@urjasetu.local|Admin@123">Fill committee admin</button></div>`}
    </div>`,
    bind() {
      $('#auth').addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await api(reg ? 'register' : 'login', Object.fromEntries(new FormData(e.target)));
          user = (await api('me')).user;
          drawNav();
          location.hash = user.role === 'admin' ? '#/admin' : '#/energy';
        } catch (err) { toast(err.message, true); }
      });
      onClick('demo', v => {
        const [email, password] = v.split('|');
        $('[name=email]').value = email;
        $('[name=password]').value = password;
      });
    }
  };
}

/* ------------------------------------------------------------------ Router */
const ROUTES = { home, learn, planner, community, energy, support, admin, login };
const NEEDS = { energy: 'user', support: 'user', admin: 'admin' };

function drawNav() {
  const links = [['home', 'Home'], ['learn', 'Learn'], ['planner', 'Solar Planner'], ['community', 'Community']];
  if (user?.role === 'resident') links.push(['energy', 'My Energy'], ['support', 'Support']);
  if (user?.role === 'admin') links.push(['support', 'Tickets'], ['admin', 'Committee']);
  const here = location.hash.split('/')[1] || 'home';
  $('#nav').innerHTML = links.map(([k, n]) => `<a href="#/${k}" ${k === here ? 'class="active" aria-current="page"' : ''}>${n}</a>`).join('')
    + (user ? '<button class="small ghost" id="out">Sign out</button>' : '<a class="btn small" href="#/login">Sign in</a>');
  $('#out')?.addEventListener('click', async () => {
    await api('logout', {});
    user = null;
    location.hash = '#/home';
    drawNav();
    render();
  });
}

let drawn = '', turn = 0;
async function render() {
  const mine = ++turn;
  let [, name = 'home', arg] = location.hash.split('/');
  if (!ROUTES[name]) name = 'home';
  if (NEEDS[name] && !user) { location.hash = '#/login'; return; }
  if ((NEEDS[name] === 'admin' && user.role !== 'admin') || (name === 'energy' && user.role === 'admin')) { location.hash = '#/home'; return; }
  try {
    const page = await ROUTES[name](arg);
    if (mine !== turn) return;                      // a newer navigation won
    const same = drawn === location.hash, y = scrollY;
    app.innerHTML = page.html;
    page.bind?.();
    drawn = location.hash;
    scrollTo({ top: same ? y : 0, behavior: 'instant' });
  } catch (err) {
    app.innerHTML = `<div class="alert">${esc(err.message)}</div>`;
  }
  drawNav();
}

$('#menu').addEventListener('click', () => $('#menu').setAttribute('aria-expanded', $('#nav').classList.toggle('open')));
$('#nav').addEventListener('click', () => $('#nav').classList.remove('open'));
$('.skip').addEventListener('click', e => { e.preventDefault(); app.focus(); });
addEventListener('hashchange', render);
(async () => {
  try { user = (await api('me')).user; } catch { user = null; }
  drawNav();
  render();
})();
