// Bangla / English switch. The UI is written in Bangla; in English mode every
// visible text node and placeholder is translated phrase by phrase, and switching
// back restores the original text. User-entered data (inputs, notes) is left alone.
import { DICT } from './i18n-dict.js';

let lang = localStorage.getItem('mst.lang') === 'en' ? 'en' : 'bn';
let keys = null; let re = null;
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const ORIG = new WeakMap();
const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);

function build() {
  keys = Object.keys(DICT).sort((a, b) => b.length - a.length);
  const alt = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // whole words only, so short keys never change the inside of other words
  re = new RegExp(`(?<![\u0980-\u09FF])(?:${alt})(?![\u0980-\u09FF])`, 'g');
}
export function tr(text) {
  if (!text || !/[ঀ-৿]/.test(text)) return text;
  if (!re) build();
  let out = text.replace(re, (m) => DICT[m]).replace(/।/g, '.').replace(/ {2,}/g, ' ');
  out = out.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  return out;
}
const skipNode = (el) => !el || el.closest('[data-noi18n]') || SKIP.has(el.tagName) || el.isContentEditable;

function translateNode(node) {
  if (node.nodeType === 3) {
    const p = node.parentElement;
    if (skipNode(p)) return;
    const cur = node.nodeValue;
    let o = ORIG.get(node);
    if (lang === 'en') {
      if (!/[ঀ-৿]/.test(cur)) return;
      if (!o || o.out !== cur) o = { src: cur };
      const t = tr(o.src);
      if (t !== cur) { o.out = t; ORIG.set(node, o); node.nodeValue = t; }
    } else if (o && o.out === cur) { node.nodeValue = o.src; ORIG.delete(node); }
    return;
  }
  if (node.nodeType !== 1 || node.closest('[data-noi18n]')) return;
  ATTRS.forEach((a) => {
    if (!node.hasAttribute(a)) return;
    const key = 'data-bn-' + a;
    if (lang === 'en') {
      const v = node.getAttribute(a);
      const src = node.getAttribute(key);
      if (src && tr(src) === v) return; // already translated
      if (!/[\u0980-\u09FF]/.test(v)) return;
      const t = tr(v);
      node.setAttribute(key, v);
      if (t !== v) node.setAttribute(a, t);
    } else if (node.hasAttribute(key)) { node.setAttribute(a, node.getAttribute(key)); node.removeAttribute(key); }
  });
  if (node.tagName === 'OPTION' || node.tagName === 'OPTGROUP') {
    if (node.tagName === 'OPTGROUP' && node.label) { if (lang === 'en') { node.dataset.bnLabel = node.dataset.bnLabel || node.label; node.label = tr(node.dataset.bnLabel); } else if (node.dataset.bnLabel) node.label = node.dataset.bnLabel; }
  }
  if (skipNode(node)) return; // inputs: placeholders done above, values are user data
  if (node.tagName === 'SELECT') { [...node.querySelectorAll('option, optgroup')].forEach(translateDeep); return; }
  node.childNodes.forEach(translateDeep);
}
function translateDeep(node) {
  if (node.nodeType === 1 && (node.tagName === 'OPTION')) {
    // options are inside SELECT (skipped as form data) – translate their label text only
    const t = node.firstChild;
    if (t && t.nodeType === 3) {
      if (lang === 'en' && /[ঀ-৿]/.test(t.nodeValue)) { node.dataset.bn = node.dataset.bn || t.nodeValue; t.nodeValue = tr(node.dataset.bn); }
      else if (lang === 'bn' && node.dataset.bn) t.nodeValue = node.dataset.bn;
    }
    return;
  }
  translateNode(node);
}

let busy = false;
export function translateAll(root = document.body) {
  busy = true;
  try { translateDeep(root); document.title = lang === 'en' ? tr(document.title) : document.title; } finally { busy = false; }
}

export function getLang() { return lang; }
export function setLang(l) {
  lang = l === 'en' ? 'en' : 'bn';
  localStorage.setItem('mst.lang', lang);
  document.documentElement.lang = lang;
  translateAll();
}

export function initI18n() {
  document.documentElement.lang = lang;
  const obs = new MutationObserver((muts) => {
    if (busy || lang === 'bn') return;
    busy = true;
    try {
      muts.forEach((m) => {
        if (m.type === 'characterData') translateNode(m.target);
        else if (m.type === 'attributes') translateNode(m.target);
        else m.addedNodes.forEach(translateDeep);
      });
    } finally { busy = false; }
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  if (lang === 'en') translateAll();
}
