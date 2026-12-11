/* A small rich-text box: bold, italic, underline, highlight. Used for the job description and notes.
   Formatting is reduced to <b> <i> <u> <mark> plus newlines, so nothing else (scripts, styles,
   links from a pasted page) is ever saved or shown. */
window.RichText = (function () {
  'use strict';

  // Highlight colours. Saved as <mark>, <mark class="red"> and <mark class="green">.
  const COLORS = {
    h: { name: 'yellow', hex: '#FFE98A', rgb: 'rgb(255,233,138)' },
    r: { name: 'red', hex: '#FFB9B3', rgb: 'rgb(255,185,179)' },
    g: { name: 'green', hex: '#B4E8B0', rgb: 'rgb(180,232,176)' },
  };
  const KEYS = Object.keys(COLORS);
  const BLOCKS = /^(DIV|P|LI|UL|OL|H[1-6]|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE)$/;
  const SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|TITLE|TEXTAREA|SVG)$/i;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const TOOLS = [
    { cmd: 'bold', label: 'Bold', hint: 'Bold (⌘B)', face: '<b>B</b>' },
    { cmd: 'italic', label: 'Italic', hint: 'Italic (⌘I)', face: '<i>I</i>' },
    { cmd: 'underline', label: 'Underline', hint: 'Underline (⌘U)', face: '<u>U</u>' },
    ...KEYS.map((k) => ({ cmd: 'highlight', color: k, label: `Highlight ${COLORS[k].name}`, hint: `Highlight ${COLORS[k].name}`, face: `<span class="swatch" style="background-color:${COLORS[k].hex}"></span>` })),
    { cmd: 'clear', label: 'Clear formatting', hint: 'Remove formatting from the selected text', face: 'Clear' },
  ];

  const isClear = (c) => !c || c === 'transparent' || c === 'initial' || c === 'inherit' || /^rgba\(.*,\s*0\)$/.test(c);

  // Which highlight (a key of COLORS) a background colour is; '' for none. An unknown colour counts as yellow.
  const colorKey = (c) => isClear(c) ? '' : KEYS.find((k) => COLORS[k].rgb === c.replace(/\s/g, '')) || 'h';
  const setColor = (m, key) => KEYS.forEach((k) => { m[k] = k === key; });

  // Read a DOM tree as a list of { text, marks } runs, where marks is some of "biuhrg".
  function runsFrom(root) {
    const runs = [];
    const push = (text, m) => {
      text = text.replace(/ /g, ' ').replace(/\r\n?/g, '\n').replace(/[​﻿]/g, '');
      if (!text) return;
      const marks = [...'biu', ...KEYS].filter((k) => m[k]).join('');
      const last = runs[runs.length - 1];
      if (last && last.marks === marks) last.text += text; else runs.push({ text, marks });
    };
    const newLine = () => { const last = runs[runs.length - 1]; if (last && !last.text.endsWith('\n')) push('\n', {}); };
    (function walk(node, marks) {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { push(n.data, marks); continue; }
        if (n.nodeType !== 1 || SKIP.test(n.tagName)) continue;
        if (n.tagName === 'BR') { push('\n', marks); continue; }
        const m = { ...marks }, s = n.style || {};
        if (/^(B|STRONG)$/.test(n.tagName)) m.b = true;
        if (/^(I|EM)$/.test(n.tagName)) m.i = true;
        if (n.tagName === 'U') m.u = true;
        if (n.tagName === 'MARK') setColor(m, KEYS.find((k) => n.classList.contains(COLORS[k].name)) || 'h');
        if (s.fontWeight) m.b = s.fontWeight === 'bold' || +s.fontWeight >= 600;
        if (s.fontStyle) m.i = s.fontStyle === 'italic';
        if (/underline/.test(s.textDecoration)) m.u = true;
        if (s.backgroundColor) setColor(m, colorKey(s.backgroundColor));
        const block = BLOCKS.test(n.tagName);
        if (block) newLine();
        walk(n, m);
        if (block) newLine();
      }
    })(root, {});
    while (runs.length && !(runs[0].text = runs[0].text.trimStart())) runs.shift();
    while (runs.length && !(runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd())) runs.pop();
    return runs;
  }

  const TAGS = {
    b: ['<b>', '</b>'], i: ['<i>', '</i>'], u: ['<u>', '</u>'],
    h: ['<mark>', '</mark>'], r: ['<mark class="red">', '</mark>'], g: ['<mark class="green">', '</mark>'],
  };
  // On screen a highlight is an inline style, which is the form the browser's own highlight command can undo.
  const SCREEN = { ...TAGS };
  KEYS.forEach((k) => { SCREEN[k] = [`<span style="background-color:${COLORS[k].hex}">`, '</span>']; });
  const toHtml = (runs, tags) => runs.map((r) => {
    const ms = [...r.marks];
    return ms.map((m) => tags[m][0]).join('') + esc(r.text) + ms.reverse().map((m) => tags[m][1]).join('');
  }).join('');
  const toText = (runs) => runs.map((r) => r.text).join('');

  // What to save: the plain text, plus the formatted version when there is any formatting.
  function read(el) {
    const runs = runsFrom(el);
    return { text: toText(runs), html: runs.some((r) => r.marks) ? toHtml(runs, TAGS) : '' };
  }

  // Safe HTML to show. Falls back to the plain text if the two saved versions disagree.
  function show(text, html) {
    text = String(text || '');
    if (html) {
      const runs = runsFrom(new DOMParser().parseFromString(html, 'text/html').body);
      if (toText(runs) === text.replace(/\r\n?/g, '\n').trim()) return toHtml(runs, SCREEN);
    }
    return esc(text);
  }

  function markup({ id, label, placeholder, text, html, className = '' }) {
    return `<div class="editor">
      <div class="tools" role="toolbar" aria-label="Formatting" aria-controls="${id}">
        ${TOOLS.map((t) => `<button type="button" class="tool" data-format="${t.cmd}"${t.color ? ` data-color="${t.color}"` : ''} title="${t.hint}" aria-label="${t.label}"${t.cmd === 'clear' ? '' : ' aria-pressed="false"'}>${t.face}</button>`).join('')}
      </div>
      <div id="${id}" class="desc rich ${className}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" data-placeholder="${esc(placeholder)}">${show(text, html)}</div>
    </div>`;
  }

  // ---------- behaviour ----------
  const boxOf = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.rich'); };
  const typingColor = () => KEYS.find((k) => COLORS[k].rgb === document.queryCommandValue('backColor').replace(/\s/g, '')) || '';
  let lastRange = null; // where the selection was, so toolbar buttons also work from the keyboard

  function refresh() {
    const sel = getSelection();
    const box = sel.rangeCount ? boxOf(sel.anchorNode) : null;
    if (box && boxOf(sel.focusNode) === box) lastRange = { box, range: sel.getRangeAt(0).cloneRange() };
    document.querySelectorAll('.tool[aria-pressed]').forEach((b) => {
      const on = box && b.closest('.editor').contains(box)
        && (b.dataset.format === 'highlight' ? highlightAt(sel, box) === b.dataset.color : document.queryCommandState(b.dataset.format));
      b.setAttribute('aria-pressed', String(!!on));
    });
  }
  // The highlight colour at the cursor or the start of the selection.
  function highlightAt(sel, box) {
    const r = sel.getRangeAt(0);
    let n = r.startContainer;
    if (r.collapsed) return typingColor();
    // A selection starting at the very end of a text node really starts in the next one.
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode;
      if (!r.intersectsNode(t)) continue;
      if (t === r.startContainer && r.startOffset >= t.length) continue;
      n = t; break;
    }
    for (let e = n.nodeType === 1 ? n : n.parentElement; e && e !== box; e = e.parentElement) {
      if (e.style.backgroundColor) return colorKey(e.style.backgroundColor);
    }
    return '';
  }

  // Turn highlighting off while typing: end the highlight at the cursor and carry on after it.
  function stepOut(sel, box) {
    let mark = null;
    for (let e = sel.anchorNode.parentElement; e && e !== box; e = e.parentElement) if (!isClear(e.style.backgroundColor)) mark = e;
    if (!mark) return false;
    const r = sel.getRangeAt(0).cloneRange();
    r.setEndAfter(mark);
    const tail = r.extractContents();
    const spot = document.createTextNode('\u200b'); // invisible; stripped when saving
    mark.after(spot);
    if (tail.textContent) spot.after(tail);
    sel.collapse(spot, 1);
    return true;
  }

  // The browser scrolls the box when it applies formatting, so hold everything where it was.
  function format(btn) {
    const held = [];
    for (let e = btn.closest('.editor').querySelector('.rich'); e; e = e.parentElement) held.push([e, e.scrollTop]);
    applyFormat(btn);
    held.forEach(([e, y]) => { if (e.scrollTop !== y) e.scrollTop = y; });
  }
  function applyFormat(btn) {
    const box = btn.closest('.editor').querySelector('.rich');
    if (document.activeElement !== box) {
      box.focus({ preventScroll: true });
      if (lastRange && lastRange.box === box) { const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange.range); }
    }
    const sel = getSelection();
    if (!sel.rangeCount || boxOf(sel.anchorNode) !== box) return;
    const run = (cmd, val) => document.execCommand(cmd, false, val);
    run('styleWithCSS', false);
    const cmd = btn.dataset.format;
    if (cmd === 'highlight') {
      run('styleWithCSS', true);
      const on = highlightAt(sel, box) === btn.dataset.color;
      if (!(on && sel.isCollapsed && stepOut(sel, box))) run('hiliteColor', on ? 'transparent' : COLORS[btn.dataset.color].hex);
    } else if (cmd === 'clear') {
      run('removeFormat');
    } else run(cmd);
    refresh();
  }

  document.addEventListener('selectionchange', refresh);
  // Keep the text selected while a toolbar button is clicked.
  document.addEventListener('mousedown', (e) => { if (e.target.closest('.tool')) e.preventDefault(); });
  document.addEventListener('click', (e) => { const b = e.target.closest('.tool'); if (b) format(b); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.metaKey || e.ctrlKey || !boxOf(e.target)) return;
    e.preventDefault();
    document.execCommand('insertLineBreak');
  });
  // Keyboard shortcuts go through the toolbar too, so they behave the same.
  document.addEventListener('keydown', (e) => {
    const box = boxOf(e.target);
    if (!box || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    const cmd = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
    if (!cmd) return;
    e.preventDefault();
    format(box.closest('.editor').querySelector(`[data-format="${cmd}"]`));
  });
  // Pasted text comes in plain, without the website's fonts and colours.
  function insertPlain(text) {
    document.execCommand('insertHTML', false, esc(text.replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>'));
  }
  document.addEventListener('paste', (e) => {
    if (!boxOf(e.target)) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) insertPlain(text);
  });
  document.addEventListener('drop', (e) => {
    const box = boxOf(e.target);
    if (!box || (getSelection().toString() && boxOf(getSelection().anchorNode) === box)) return; // moving text within the box is fine
    e.preventDefault();
    const text = e.dataTransfer.getData('text/plain');
    if (text) { box.focus(); insertPlain(text); }
  });
  document.addEventListener('input', (e) => {
    const box = boxOf(e.target);
    if (box && !box.textContent && box.querySelectorAll('br').length <= 1) box.innerHTML = ''; // bring the placeholder back
  });

  return { markup, read };
})();
