/* JobBoard client — plain JS, talks to server.js */
(function () {
  'use strict';

  const PALETTE = [
    { dot: '#14B8A6', soft: '#D9F3EF', ink: '#0B5E57' },
    { dot: '#F97316', soft: '#FDE8D7', ink: '#9A3412' },
    { dot: '#8B5CF6', soft: '#ECE4FD', ink: '#5B21B6' },
    { dot: '#0EA5E9', soft: '#DCEFFB', ink: '#075985' },
    { dot: '#EC4899', soft: '#FCE4F1', ink: '#9D174D' },
    { dot: '#84CC16', soft: '#ECF7D6', ink: '#3F6212' },
  ];
  const STATUS_COLORS = {
    'Applied': ['#EEF0F3', '#3B4250'],
    'Follow-up due': ['#FDF0D9', '#8A4B00'],
    'Callback': ['#DDF3E6', '#17603A'],
    'Interviewing': ['#E3EAFD', '#1E40AF'],
    'Offer': ['#D9F3EF', '#0B5E57'],
    'Rejected': ['#F5E4E4', '#8B1E1E'],
  };
  const FU_TYPES = ['Email sent', 'Callback', 'Interview', 'Response', 'Note'];
  const FU_DOT = { 'Email sent': '#9EA3AE', 'Callback': '#34C27A', 'Interview': '#2F5BEA', 'Response': '#F5A524', 'Note': '#9EA3AE' };

  const state = { meta: null, jobs: [], filter: 'all', q: '', selId: null, fuType: 'Email sent', addingContact: false };

  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const isoDay = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const uid = () => Math.random().toString(16).slice(2, 12);
  const fmtDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso + 'T12:00:00');
    if (isNaN(d)) return iso;
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts);
  };
  const fmtTime = (hm) => {
    if (!hm) return '';
    const [h, m] = hm.split(':').map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  };
  // When the application was submitted ("HH:MM"). Applications saved before times were tracked
  // fall back to when they were added to JobBoard, if that was on the day they were submitted.
  const appliedTimeOf = (j) => {
    if (j.appliedTime) return j.appliedTime;
    const d = new Date(j.createdAt);
    if (isNaN(d) || isoDay(d) !== j.appliedDate) return '';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const nowTime = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const catColor = (cat) => {
    const i = state.meta.categories.indexOf(cat);
    return PALETTE[(i < 0 ? state.meta.categories.length : i) % PALETTE.length];
  };
  const statusColor = (s) => STATUS_COLORS[s] || ['#EEF0F3', '#3B4250'];
  const href = (u) => {
    u = String(u || '').trim();
    if (!u) return '';
    return /^https?:\/\//i.test(u) ? u : 'https://' + u;
  };
  const needsFollowUp = (j) => j.status === 'Follow-up due' || (j.followUpOn && j.followUpOn <= today() && !['Rejected', 'Offer'].includes(j.status));

  // ---------- api ----------
  async function api(method, url, body, headers) {
    const opts = { method, headers: Object.assign({ 'X-JobBoard': '1' }, headers || {}) };
    if (body instanceof Blob) opts.body = body;
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      setOffline(true);
      throw new Error('JobBoard isn’t running, so that wasn’t saved. Open the JobBoard app to start it, then try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  // ---------- connection to the server ----------
  // The open tab holds /api/presence so the server knows it's in use. If the server goes away
  // (it stopped, or the Mac slept), show a banner; EventSource keeps retrying, and once the
  // server is back the page refreshes its data and hides the banner.
  let offline = false;
  function setOffline(on) {
    if (offline === on) return;
    offline = on;
    $('#offline').hidden = !on;
  }
  function connectPresence() {
    const es = new EventSource('/api/presence');
    es.onopen = async () => {
      if (!offline) return;
      try {
        state.jobs = await api('GET', '/api/jobs');
        if (!selected()) state.selId = state.jobs[0] ? state.jobs[0].id : null;
        renderAll();
      } catch { return; }
      setOffline(false);
      toast('Reconnected to JobBoard');
    };
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) setTimeout(connectPresence, 3000);
      fetch('/api/meta', { cache: 'no-store' }).then(() => setOffline(false), () => setOffline(true));
    };
  }
  // Tell the server this tab is really closing (or reloading), so it can stop soon after.
  window.addEventListener('pagehide', () => {
    fetch('/api/presence', { method: 'POST', keepalive: true, headers: { 'X-JobBoard': '1' } }).catch(() => {});
  });

  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.className = 'toast'), 2200);
  }
  // The ✕ on a card: mark the job Rejected, or undo that and restore its earlier status.
  async function toggleRejected(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    const fields = job.status === 'Rejected'
      ? { status: job.statusBeforeRejected || 'Applied', statusBeforeRejected: '' }
      : { status: 'Rejected', statusBeforeRejected: job.status };
    try {
      const updated = await api('PUT', '/api/jobs/' + id, fields);
      replaceJob(updated);
      renderSidebar();
      renderList();
      if (id === state.selId) {
        const dy = $('#detail').scrollTop;
        renderDetail();
        $('#detail').scrollTop = dy;
      }
      toast(updated.status === 'Rejected' ? `${updated.company} marked as rejected` : `${updated.company} moved back to ${updated.status}`);
    } catch (e) {
      toast(e.message, true);
    }
  }
  const selected = () => state.jobs.find((j) => j.id === state.selId) || null;
  function replaceJob(job) {
    const i = state.jobs.findIndex((j) => j.id === job.id);
    if (i >= 0) state.jobs[i] = job; else state.jobs.unshift(job);
  }
  async function save(fields, quiet) {
    const job = selected();
    if (!job) return;
    try {
      const updated = await api('PUT', '/api/jobs/' + job.id, fields);
      replaceJob(updated);
      renderSidebar();
      renderList();
      if (!quiet) toast('Saved');
      return updated;
    } catch (e) {
      toast(e.message, true);
    }
  }
  async function uploadPdf(jobId, kind, file) {
    if (!file) return;
    if (file.type && file.type !== 'application/pdf') throw new Error(file.name + ' is not a PDF');
    return api('PUT', `/api/jobs/${jobId}/files/${kind}`, file, { 'Content-Type': 'application/pdf', 'X-Filename': encodeURIComponent(file.name) });
  }

  // ---------- sidebar ----------
  function renderSidebar() {
    const items = [{ key: 'all', label: 'All applications', dot: '#E9EAEE', count: state.jobs.length }].concat(
      state.meta.categories.map((c) => ({ key: 'cat:' + c, label: c, dot: catColor(c).dot, count: state.jobs.filter((j) => j.category === c).length }))
    );
    $('#catList').innerHTML = items.map((it) => `
      <button type="button" class="side-item" data-filter="${esc(it.key)}" aria-current="${state.filter === it.key}">
        <span class="swatch" style="background:${it.dot}"></span><span>${esc(it.label)}</span><span class="count">${it.count}</span>
      </button>`).join('');
    const attn = [
      { key: 'attn:followup', label: 'Follow-up due', dot: '#F5A524', count: state.jobs.filter(needsFollowUp).length },
      { key: 'attn:callback', label: 'Callbacks', dot: '#34C27A', count: state.jobs.filter((j) => j.status === 'Callback').length },
      { key: 'attn:interviewing', label: 'Interviewing', dot: '#2F5BEA', count: state.jobs.filter((j) => j.status === 'Interviewing').length },
    ];
    const closed = [
      { key: 'closed:rejected', label: 'Rejected', dot: '#D92D20', count: state.jobs.filter((j) => j.status === 'Rejected').length },
    ];
    const dotItem = (it) => `
      <button type="button" class="side-item" data-filter="${it.key}" aria-current="${state.filter === it.key}">
        <span class="dot" style="background:${it.dot}"></span><span>${it.label}</span><span class="count">${it.count}</span>
      </button>`;
    $('#attnList').innerHTML = attn.map(dotItem).join('');
    $('#closedList').innerHTML = closed.map(dotItem).join('');
    renderDaily();
  }

  // Applications submitted on each of the last 7 days (by "Date applied"); click a day to list them.
  function renderDaily() {
    const now = new Date();
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const iso = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
      days.push({ iso, count: state.jobs.filter((j) => j.appliedDate === iso).length });
    }
    const max = Math.max(1, ...days.map((d) => d.count));
    const week = days.reduce((n, d) => n + d.count, 0);
    const bars = days.map((d, i) => {
      const date = new Date(d.iso + 'T12:00:00');
      const name = i === 6 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
      const key = 'day:' + d.iso;
      return `
      <button type="button" class="day-bar${i === 6 ? ' is-today' : ''}" data-filter="${key}" aria-current="${state.filter === key}"
        aria-label="${esc(name)}: ${d.count} ${d.count === 1 ? 'application' : 'applications'}" title="${esc(name)}">
        <span class="day-count">${d.count}</span>
        <span class="day-track"><span class="day-fill" style="height:${Math.round((d.count / max) * 100)}%"></span></span>
        <span class="day-name">${esc(date.toLocaleDateString(undefined, { weekday: 'narrow' }))}</span>
      </button>`;
    }).join('');
    $('#dailyList').innerHTML = `
      <div class="daily-sum"><span><strong>${days[6].count}</strong> today</span><span><strong>${week}</strong> last 7 days</span></div>
      <div class="daily-bars">${bars}</div>`;
  }

  // ---------- list ----------
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.jobs.filter((j) => {
      const f = state.filter;
      if (f.startsWith('cat:') && j.category !== f.slice(4)) return false;
      if (f === 'attn:followup' && !needsFollowUp(j)) return false;
      if (f === 'attn:callback' && j.status !== 'Callback') return false;
      if (f === 'attn:interviewing' && j.status !== 'Interviewing') return false;
      if (f === 'closed:rejected' && j.status !== 'Rejected') return false;
      if (f.startsWith('day:') && j.appliedDate !== f.slice(4)) return false;
      if (!q) return true;
      const hay = [j.company, j.role, j.location, j.source, j.notes, ...(j.contacts || []).map((c) => c.name + ' ' + c.email)].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  function filterTitle() {
    const f = state.filter;
    if (f === 'all') return 'All applications';
    if (f.startsWith('cat:')) return f.slice(4);
    if (f.startsWith('day:')) return f.slice(4) === today() ? 'Applied today' : 'Applied ' + fmtDate(f.slice(4));
    return { 'attn:followup': 'Follow-up due', 'attn:callback': 'Callbacks', 'attn:interviewing': 'Interviewing', 'closed:rejected': 'Rejected' }[f];
  }
  function renderList() {
    const list = filtered();
    $('#listTitle').textContent = filterTitle();
    $('#listCount').textContent = list.length + (list.length === 1 ? ' application' : ' applications');
    if (!list.length) {
      $('#rows').innerHTML = `<div class="empty">${state.jobs.length ? 'No applications match.' : 'No applications yet. Add your first one.'}</div>`;
      return;
    }
    $('#rows').innerHTML = list.map((j) => {
      const c = catColor(j.category), s = statusColor(j.status);
      const due = needsFollowUp(j) && j.status !== 'Follow-up due' ? '<span class="pill" style="background:#FDF0D9;color:#8A4B00">Follow up</span>' : '';
      const rejected = j.status === 'Rejected';
      const rejectLabel = rejected ? `Undo rejected for ${esc(j.company)}` : `Mark ${esc(j.company)} as rejected`;
      return `
      <div class="row-wrap${rejected ? ' is-rejected' : ''}">
      <button type="button" class="reject-btn" data-reject="${esc(j.id)}" aria-pressed="${rejected}" aria-label="${rejectLabel}" title="${rejected ? 'Undo rejected' : 'Mark as rejected'}">${ICON.x}</button>
      <button type="button" class="row" data-id="${esc(j.id)}" aria-current="${j.id === state.selId}">
        <span class="row-top">
          <span class="avatar" style="background:${c.soft};color:${c.ink}">${esc((j.company || '?').charAt(0).toUpperCase())}</span>
          <span class="row-text"><span class="row-company">${esc(j.company)}</span><span class="row-role">${esc(j.role || 'No role set')}</span></span>
        </span>
        <span class="row-meta">
          <span class="pill" style="background:${s[0]};color:${s[1]}">${esc(j.status)}</span>${due}
          <span>Applied ${esc(fmtDate(j.appliedDate))}${appliedTimeOf(j) ? ', ' + esc(fmtTime(appliedTimeOf(j))) : ''}</span>
        </span>
      </button>
      </div>`;
    }).join('');
  }

  // ---------- detail ----------
  const ICON = {
    link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2F5BEA" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>',
    out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    folder: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  };

  function renderDetail() {
    const el = $('#detail');
    const j = selected();
    if (!j) {
      el.innerHTML = `<div class="welcome">
        <h2>${state.jobs.length ? 'Pick an application' : 'Welcome to JobBoard'}</h2>
        <p class="muted">${state.jobs.length ? 'Choose one from the list to see its documents, contacts and follow-ups.' : 'Add the jobs you apply to, with the resume and cover letter you sent. Everything is saved to a folder on your computer.'}</p>
        <button type="button" class="btn btn-primary" data-action="new">${ICON.plus} New application</button>
      </div>`;
      return;
    }
    const c = catColor(j.category), s = statusColor(j.status);
    const catOpts = state.meta.categories.concat(state.meta.categories.includes(j.category) ? [] : [j.category])
      .map((x) => `<option ${x === j.category ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const stOpts = state.meta.statuses.concat(state.meta.statuses.includes(j.status) ? [] : [j.status])
      .map((x) => `<option ${x === j.status ? 'selected' : ''}>${esc(x)}</option>`).join('');

    el.innerHTML = `
    <header class="detail-head">
      <div class="head-main">
        <div class="chips">
          <label class="sr-only" for="f-category">Category</label>
          <select id="f-category" class="chip-select" data-field="category" style="background-color:${c.soft};color:${c.ink}">${catOpts}</select>
          <label class="sr-only" for="f-status">Status</label>
          <select id="f-status" class="chip-select" data-field="status" style="background-color:${s[0]};color:${s[1]}">${stOpts}</select>
        </div>
        <label class="sr-only" for="f-company">Company</label>
        <input id="f-company" class="inline h-company" data-field="company" value="${esc(j.company)}">
        <label class="sr-only" for="f-role">Role</label>
        <input id="f-role" class="inline h-role" data-field="role" value="${esc(j.role)}" placeholder="Role title">
        <div class="facts">
          <label class="fact">Location<input class="inline" data-field="location" value="${esc(j.location)}" placeholder="Add location"></label>
          <label class="fact">Date applied<input class="inline" type="date" data-field="appliedDate" value="${esc(j.appliedDate)}"></label>
          <label class="fact">Time applied<input class="inline" type="time" data-field="appliedTime" value="${esc(appliedTimeOf(j))}"></label>
          <label class="fact">Found via<input class="inline" data-field="source" value="${esc(j.source)}" placeholder="LinkedIn, referral…"></label>
        </div>
      </div>
      <div class="head-actions">
        ${j.postingUrl ? `<a class="btn btn-dark" href="${esc(href(j.postingUrl))}" target="_blank" rel="noopener">Open posting ${ICON.out}</a>` : ''}
        ${state.meta.canReveal ? `<button type="button" class="btn btn-ghost" data-action="reveal">${ICON.folder} Show folder</button>` : ''}
        <button type="button" class="icon-btn danger" data-action="archive" aria-label="Archive this application" title="Archive (moves its folder to _archive)">${ICON.trash}</button>
      </div>
    </header>

    <div class="cards">
      <section class="card">
        <div class="card-head"><h3>Links</h3></div>
        ${linkRow('Company website', 'companyUrl', j.companyUrl)}
        ${linkRow('Job posting', 'postingUrl', j.postingUrl)}
      </section>
      <section class="card">
        <div class="card-head"><h3>Submitted documents</h3></div>
        ${docRow(j, 'resume', 'Resume', j.resumeFile)}
        ${docRow(j, 'cover', 'Cover letter', j.coverFile)}
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h3>Job description</h3><span class="muted">Saved copy, in case the posting comes down</span></div>
      ${RichText.markup({ id: 'f-desc', label: 'Job description', placeholder: 'Paste the job description here', text: j.description, html: j.descriptionHtml })}
    </section>

    <section class="card">
      <div class="card-head"><h3>Notes</h3><span class="muted">Anything else about this application</span></div>
      ${RichText.markup({ id: 'f-notes', className: 'notes-box', label: 'Notes', placeholder: 'Thoughts, salary range, questions to ask, how it went…', text: j.notes, html: j.notesHtml })}
    </section>

    <div class="cards">
      <section class="card" id="contactsCard">${contactsHtml(j)}</section>
      <section class="card" id="fuCard">${followUpsHtml(j)}</section>
    </div>`;
    autosize($('#f-desc'));
    autosize($('#f-notes'), 100);
  }

  function linkRow(label, field, value) {
    const id = 'f-' + field;
    return `<div class="link-row">
      <span class="link-icon">${ICON.link}</span>
      <span class="link-body"><label for="${id}">${label}</label><input id="${id}" class="inline" type="url" data-field="${field}" value="${esc(value)}" placeholder="Paste a URL"></span>
      ${value ? `<a class="icon-btn link-open" href="${esc(href(value))}" target="_blank" rel="noopener" aria-label="Open ${label}">${ICON.out}</a>` : ''}
    </div>`;
  }

  function docRow(j, kind, label, file) {
    const url = `/api/jobs/${j.id}/files/${kind}`;
    return `<div class="doc">
      <span class="doc-badge ${file ? '' : 'none'}">PDF</span>
      <span class="doc-body"><span class="doc-kind">${label}</span><span class="doc-name" title="${esc(file)}">${file ? esc(file.replace(/^(Resume|Cover Letter) - /, '')) : 'Not added yet'}</span></span>
      <span class="doc-actions">
        ${file ? `<a class="btn btn-ghost btn-sm" href="${url}" target="_blank" rel="noopener">View</a>` : ''}
        <label class="btn ${file ? 'btn-ghost' : 'btn-primary'} btn-sm">${file ? 'Replace' : 'Upload'}<input type="file" accept="application/pdf" class="sr-only" data-upload="${kind}"></label>
      </span>
    </div>`;
  }

  function contactsHtml(j) {
    const list = j.contacts || [];
    return `
      <div class="card-head"><h3>Contacts &amp; recruiters</h3>
        <button type="button" class="icon-btn" data-action="add-contact" aria-label="Add contact">${ICON.plus}</button></div>
      ${state.addingContact ? `
        <form class="mini-form" id="contactForm">
          <input class="field" name="name" placeholder="Name" aria-label="Name" required>
          <input class="field" name="title" placeholder="Title (Recruiter…)" aria-label="Title">
          <input class="field" name="email" type="email" placeholder="Email" aria-label="Email">
          <input class="field" name="phone" placeholder="Phone" aria-label="Phone">
          <input class="field span2" name="linkedin" placeholder="LinkedIn URL" aria-label="LinkedIn URL">
          <textarea class="field span2" name="notes" rows="2" placeholder="Notes" aria-label="Notes"></textarea>
          <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-action="cancel-contact">Cancel</button><button class="btn btn-primary btn-sm">Add contact</button></div>
        </form>` : ''}
      ${list.map((p) => `
        <div class="person">
          <span class="person-av">${esc(initials(p.name))}</span>
          <div class="person-body">
            <strong>${esc(p.name)}</strong>
            ${p.title ? `<span class="muted">${esc(p.title)}</span>` : ''}
            ${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}
            ${p.phone ? `<span>${esc(p.phone)}</span>` : ''}
            ${p.linkedin ? `<a href="${esc(href(p.linkedin))}" target="_blank" rel="noopener">LinkedIn</a>` : ''}
            ${p.notes ? `<span class="muted" style="white-space:pre-line">${esc(p.notes)}</span>` : ''}
          </div>
          <button type="button" class="icon-btn danger" data-remove-contact="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">${ICON.x}</button>
        </div>`).join('')}
      ${!list.length && !state.addingContact ? '<div class="empty" style="padding:16px">No contacts yet.</div>' : ''}`;
  }

  function followUpsHtml(j) {
    const list = (j.followUps || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return `
      <div class="card-head"><h3>Follow-ups &amp; callbacks</h3></div>
      <label class="followup-on">Next follow-up
        <input class="field" type="date" data-field="followUpOn" value="${esc(j.followUpOn)}" style="min-height:36px">
        ${j.followUpOn && j.followUpOn <= today() ? '<span class="pill" style="background:#FDF0D9;color:#8A4B00">Due</span>' : ''}
      </label>
      <div class="types" role="group" aria-label="Type">
        ${FU_TYPES.map((t) => `<button type="button" class="type-btn" data-fu-type="${t}" aria-pressed="${state.fuType === t}">${t}</button>`).join('')}
      </div>
      <form class="composer" id="fuForm">
        <label class="sr-only" for="fu-note">What happened</label>
        <input id="fu-note" class="field note" name="note" placeholder="What happened? e.g. Recruiter called" autocomplete="off">
        <label class="sr-only" for="fu-date">Date</label>
        <input id="fu-date" class="field" type="date" name="date" value="${today()}">
        <button class="btn btn-primary">Log</button>
      </form>
      <ol class="timeline">
        ${list.map((f) => `
          <li>
            <span class="dot" style="background:${FU_DOT[f.type] || '#9EA3AE'}"></span>
            <div class="tl-body">
              <div class="tl-top"><strong>${esc(f.type)}</strong><span class="muted">${esc(fmtDate(f.date))}</span></div>
              <span class="tl-note">${esc(f.note)}</span>
            </div>
            <button type="button" class="icon-btn danger" data-remove-fu="${esc(f.id)}" aria-label="Remove entry">${ICON.x}</button>
          </li>`).join('')}
      </ol>
      ${!list.length ? '<p class="muted" style="margin:0">Nothing logged yet.</p>' : ''}`;
  }

  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  // Grow the description box to fit its text, up to DESC_MAX_HEIGHT; past that it scrolls.
  const DESC_MAX_HEIGHT = 320;
  function autosize(t, min = 160) {
    if (!t) return;
    // Cap the height while measuring: letting the box open fully would lose its scroll position.
    t.style.maxHeight = DESC_MAX_HEIGHT + 'px';
    t.style.height = 'auto';
    const height = Math.min(DESC_MAX_HEIGHT, Math.max(min, t.scrollHeight + 4)) + 'px';
    t.style.height = height;
    t.style.maxHeight = ''; // still resizable by dragging the corner
  }

  function renderAll() {
    renderSidebar();
    renderList();
    renderDetail();
  }

  // ---------- events ----------
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.filter) {
      state.filter = t.dataset.filter;
      renderSidebar();
      renderList();
      return;
    }
    if (t.dataset.reject) {
      toggleRejected(t.dataset.reject);
      return;
    }
    if (t.classList.contains('row')) {
      state.selId = t.dataset.id;
      state.addingContact = false;
      renderList();
      renderDetail();
      $('#detail').scrollTop = 0; // wide windows: start the new job at the top
      $('#detail').scrollIntoView({ block: 'start', behavior: 'smooth' }); // narrow windows: jump down to it
      return;
    }
    if (t.dataset.fuType) {
      state.fuType = t.dataset.fuType;
      document.querySelectorAll('[data-fu-type]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fuType === state.fuType));
      return;
    }
    const j = selected();
    if (t.dataset.removeContact && j) {
      await save({ contacts: j.contacts.filter((c) => c.id !== t.dataset.removeContact) }, true);
      $('#contactsCard').innerHTML = contactsHtml(selected());
      return;
    }
    if (t.dataset.removeFu && j) {
      await save({ followUps: j.followUps.filter((f) => f.id !== t.dataset.removeFu) }, true);
      $('#fuCard').innerHTML = followUpsHtml(selected());
      return;
    }
    switch (t.dataset.action) {
      case 'new': openNew(); break;
      case 'add-contact':
        state.addingContact = true;
        $('#contactsCard').innerHTML = contactsHtml(j);
        $('#contactForm [name=name]').focus();
        break;
      case 'cancel-contact':
        state.addingContact = false;
        $('#contactsCard').innerHTML = contactsHtml(j);
        break;
      case 'reveal':
        api('POST', `/api/jobs/${j.id}/reveal`).catch((err) => toast(err.message, true));
        break;
      case 'archive':
        if (t.dataset.confirm !== '1') {
          t.dataset.confirm = '1';
          t.setAttribute('aria-label', 'Click again to archive');
          t.style.background = '#F5E4E4';
          t.style.color = '#8B1E1E';
          toast('Click the trash again to archive ' + j.company);
          setTimeout(() => { if (t.isConnected) { t.dataset.confirm = ''; t.style.background = ''; t.style.color = ''; } }, 3000);
          return;
        }
        try {
          await api('DELETE', '/api/jobs/' + j.id);
          state.jobs = state.jobs.filter((x) => x.id !== j.id);
          state.selId = null;
          renderAll();
          toast('Archived — its folder moved to _archive');
        } catch (err) { toast(err.message, true); }
        break;
    }
  });

  // Inline field edits save when you leave the field.
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.upload) {
      const j = selected();
      const file = t.files[0];
      if (!j || !file) return;
      try {
        replaceJob(await uploadPdf(j.id, t.dataset.upload, file));
        renderDetail();
        toast('PDF saved');
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (!t.dataset.field || !t.closest('#detail')) return;
    const field = t.dataset.field;
    const value = t.value.trim();
    if (field === 'company' && !value) { t.value = selected().company; return; }
    const updated = await save({ [field]: value });
    if (updated && ['category', 'status', 'companyUrl', 'postingUrl', 'followUpOn'].includes(field)) {
      const y = window.scrollY, dy = $('#detail').scrollTop;
      renderDetail();
      window.scrollTo(0, y);
      $('#detail').scrollTop = dy;
    }
  });

  // Rich-text boxes have no change event: save them on leaving if they're different.
  const RICH_FIELDS = { 'f-desc': 'description', 'f-notes': 'notes' };
  document.addEventListener('focusout', (e) => {
    const j = selected();
    const field = RICH_FIELDS[e.target.id], htmlField = field + 'Html';
    if (!field || !j) return;
    const { text, html } = RichText.read(e.target);
    if (text === (j[field] || '').replace(/\r\n?/g, '\n').trim() && html === (j[htmlField] || '')) return;
    save({ [field]: text, [htmlField]: html });
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'f-desc') autosize(e.target);
    if (e.target.id === 'f-notes') autosize(e.target, 100);
    if (e.target.id === 'search') { state.q = e.target.value; renderList(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('inline') && e.target.tagName === 'INPUT') e.target.blur();
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const j = selected();
    if (form.id === 'contactForm' && j) {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      Object.keys(d).forEach((k) => (d[k] = String(d[k]).trim()));
      if (!d.name) return;
      state.addingContact = false;
      await save({ contacts: (j.contacts || []).concat([{ id: uid(), ...d }]) }, true);
      $('#contactsCard').innerHTML = contactsHtml(selected());
      toast('Contact added');
    }
    if (form.id === 'fuForm' && j) {
      e.preventDefault();
      const note = form.note.value.trim();
      if (!note) { form.note.focus(); return; }
      const entry = { id: uid(), type: state.fuType, date: form.date.value || today(), note };
      const fields = { followUps: (j.followUps || []).concat([entry]) };
      if (state.fuType === 'Callback' && ['Applied', 'Follow-up due'].includes(j.status)) fields.status = 'Callback';
      if (state.fuType === 'Interview' && ['Applied', 'Follow-up due', 'Callback'].includes(j.status)) fields.status = 'Interviewing';
      await save(fields, true);
      renderDetail();
      toast('Logged');
    }
  });

  // ---------- new application dialog ----------
  const dlg = $('#newDialog');
  function openNew() {
    const f = $('#newForm');
    f.reset();
    $('#newCategory').innerHTML = state.meta.categories.map((c) => `<option>${esc(c)}</option>`).join('');
    if (state.filter.startsWith('cat:')) $('#newCategory').value = state.filter.slice(4);
    $('#newStatus').innerHTML = state.meta.statuses.map((c) => `<option>${esc(c)}</option>`).join('');
    $('#newDate').value = today();
    $('#newTime').value = nowTime();
    $('#newDesc').innerHTML = RichText.markup({ id: 'f-newdesc', label: 'Job description', placeholder: 'Paste the posting so you keep a copy' });
    $('#newError').textContent = '';
    dlg.showModal();
    f.company.focus();
  }
  $('#newJobBtn').addEventListener('click', openNew);
  $('#newCancel').addEventListener('click', () => dlg.close());
  $('#newForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#newSave');
    const fd = new FormData(f);
    const data = {};
    ['company', 'role', 'category', 'status', 'appliedDate', 'appliedTime', 'source', 'companyUrl', 'postingUrl', 'location']
      .forEach((k) => (data[k] = String(fd.get(k) || '').trim()));
    const desc = RichText.read($('#f-newdesc'));
    data.description = desc.text;
    data.descriptionHtml = desc.html;
    if (!data.company) { $('#newError').textContent = 'Company is required.'; return; }
    btn.disabled = true;
    try {
      let job = await api('POST', '/api/jobs', data);
      for (const kind of ['resume', 'cover']) {
        const file = f[kind].files[0];
        if (file) job = await uploadPdf(job.id, kind, file);
      }
      replaceJob(job);
      state.selId = job.id;
      if (state.filter !== 'all' && state.filter !== 'cat:' + job.category) state.filter = 'all';
      dlg.close();
      renderAll();
      toast('Application saved');
    } catch (err) {
      $('#newError').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- boot ----------
  (async function init() {
    try {
      const [meta, jobs] = await Promise.all([api('GET', '/api/meta'), api('GET', '/api/jobs')]);
      state.meta = meta;
      state.jobs = jobs;
      state.selId = jobs[0] ? jobs[0].id : null;
      $('#dataDir').textContent = 'Saving to ' + meta.dataDir;
      $('#dataDir').title = meta.dataDir;
      renderAll();
      connectPresence(); // keeps the server running while this tab is open
    } catch (e) {
      $('#detail').innerHTML = '<div class="welcome"><h2>Can’t reach JobBoard</h2><p class="muted">JobBoard isn’t running. Click the JobBoard app to start it, or run npm start.</p></div>';
    }
  })();
})();
