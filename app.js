import { t, tn, pick, getLang, setLang, applyStatic } from './i18n.js';
const $ = id => document.getElementById(id);
const icons = {
  grid:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  award:'<path d="M8 4h8v5a4 4 0 0 1-8 0zm0 1H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-5 2h10m-8 0v-2h6v2"/>',
  assessment:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v3H9zm-1 8 2 2 4-4m-6 7h8"/>',
  curriculum:'<path d="M12 6v15m0-15C9 3 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2Z"/><path d="M5 8h3m8 0h3m-14 4h3m8 0h3"/>',
  activities:'<path d="M12 3a9 9 0 0 0 0 18h1.5a1.8 1.8 0 0 0 1.3-3.1 1.6 1.6 0 0 1 1.2-2.7h1.5A3.5 3.5 0 0 0 21 12a9 9 0 0 0-9-9Z"/><path d="M7 10h.01M10 7h.01M14 7h.01M17 10h.01"/>',
  welfare:'<path d="M20 6a4.6 4.6 0 0 0-6.5 0L12 7.5 10.5 6A4.6 4.6 0 0 0 4 12.5l8 8 8-8A4.6 4.6 0 0 0 20 6Z"/><path d="M8 12h2l1 2 2-4 1 2h2"/>',
  leadership:'<circle cx="12" cy="6" r="2.5"/><circle cx="5" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><path d="M8.5 13v-1a3.5 3.5 0 0 1 7 0v1M2 20v-2a3 3 0 0 1 6 0v2m8 0v-2a3 3 0 0 1 6 0v2m-12 0v-4h4v4"/>',
  resources:'<path d="m3 9 9-6 9 6M5 9v11m14-11v11M3 20h18m-11 0v-5h4v5m-6-8h.01m8 0h.01m-4-4h.01"/>',
  community:'<circle cx="12" cy="5" r="2"/><circle cx="5" cy="13" r="2"/><circle cx="19" cy="13" r="2"/><path d="m10 7-3 4m7-4 3 4M8 18a7 7 0 0 0 8 0M2 21v-2a3 3 0 0 1 6 0v2m8 0v-2a3 3 0 0 1 6 0v2"/>',
  arrow:'<path d="m9 6 6 6-6 6"/>',
  search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.grid}</svg>`;
}
function escape(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
// Topic tuples are [id, tamilName, parentId, englishName, number].
const topicName = topic => pick(topic[1], topic[3]);
const topicFullLabel = topic => (topic[4] ? topic[4] + ' ' : '') + topicName(topic);
const sectionName = item => pick(item.name, item.name_en);
const sectionFullLabel = item => (item.number ? item.number + ' ' : '') + sectionName(item);
const docTitle = file => pick(file.title, file.title_en);
let catalog = [];
let user = null;
let documents = [];
let ready = false;
let csrf = '';
let setupAvailable = false;
let documentsFailed = false;
const route = () => location.hash.slice(1).split('/');
const section = () => catalog.find(item => item.id === route()[0]);
const activeTopic = () => section()?.topics.find(([id]) => id === route()[1]);
const topicHref = (sectionId, topicId) => '#' + sectionId + (topicId ? '/' + topicId : '');
function topicPath(item, id) {
  const byId = new Map(item.topics.map(topic => [topic[0], topic]));
  const path = [];
  const visited = new Set();
  while (byId.has(id) && !visited.has(id)) {
    visited.add(id);
    const topic = byId.get(id);
    path.push(topic);
    id = topic[2];
  }
  return path.reverse();
}
const search = $('search');
$('search-icon').innerHTML = icon('search');
const sidebarEl = $('sidebar');
const navToggle = $('nav-toggle');
const navClose = $('nav-close');
const navBackdrop = $('nav-backdrop');
function setNavOpen(open) {
  sidebarEl.classList.toggle('open', open);
  navToggle.setAttribute('aria-expanded', String(open));
  navBackdrop.hidden = !open;
  document.body.style.overflow = open ? 'hidden' : '';
}
navToggle?.addEventListener('click', () => setNavOpen(!sidebarEl.classList.contains('open')));
navClose?.addEventListener('click', () => setNavOpen(false));
navBackdrop?.addEventListener('click', () => setNavOpen(false));
sidebarEl?.addEventListener('click', event => {
  if (event.target.closest('a') && window.innerWidth <= 920) setNavOpen(false);
});
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && sidebarEl.classList.contains('open')) setNavOpen(false);
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 920 && sidebarEl.classList.contains('open')) setNavOpen(false);
});

async function api(path, options) {
  const endpoint = 'index.php?api=' + encodeURIComponent(path.split('/').at(-1)) + '&lang=' + getLang();
  const response = await fetch(endpoint, {
    ...options,
    headers: { ...options?.headers, ...(options?.method === 'POST' ? { 'X-CSRF-Token': csrf } : {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.error || t('error.generic'));
  return body;
}
function navLink(id, name, glyph, num = '') {
  const current = (section()?.id ?? '') === id ? ' aria-current="page"' : '';
  const numHtml = num ? `<span class="indicator-number">${escape(num)}</span> ` : '';
  return `<a href="#${id}"${current}>${icon(glyph)}<span>${numHtml}${escape(name)}</span></a>`;
}
function render() {
  const current = section();
  const active = activeTopic();
  const query = search.value.trim().toLowerCase();
  const isAdmin = user?.role === 'admin';
  // Search matches both languages and numbers, whichever one is showing.
  const matches = (...values) => values.some(value => String(value ?? '').toLowerCase().includes(query));
  $('navigation').innerHTML = navLink('', t('nav.all'), 'grid') + '<p>' + escape(t('nav.heading')) + '</p>' +
    catalog.map(item => navLink(item.id, sectionName(item), item.icon, item.number)).join('');
  $('breadcrumb').replaceChildren();
  const home = document.createElement('a');
  home.href = '#';
  home.textContent = t('crumb.library');
  $('breadcrumb').append(home);
  if (!current) $('breadcrumb').append(' / ' + t('crumb.all'));
  else {
    const crumbs = [[null, sectionFullLabel(current)], ...topicPath(current, active?.[0]).map(topic => [topic[0], topicFullLabel(topic)])];
    for (const [index, [id, name]] of crumbs.entries()) {
      $('breadcrumb').append(' / ');
      if (index === crumbs.length - 1) $('breadcrumb').append(name);
      else {
        const link = document.createElement('a');
        link.href = topicHref(current.id, id);
        link.textContent = name;
        $('breadcrumb').append(link);
      }
    }
  }
  $('section-navigation').hidden = !current;
  $('go-main').hidden = !active;
  $('go-parent').hidden = !active?.[2];
  if (current && active) {
    $('go-main').href = topicHref(current.id);
    $('go-parent').href = topicHref(current.id, active[2]);
  }
  $('title').textContent = active ? topicFullLabel(active) : current ? sectionFullLabel(current) : t('intro.title');
  $('summary').textContent = current ? t('intro.section') : t('intro.all');
  $('browse-title').textContent = active ? t('browse.topic') : current ? t('browse.section') : t('browse.all');
  $('account').textContent = user ? t('account.logout') : setupAvailable ? t('account.setup') : t('account.login');
  $('role').textContent = user ? t('account.role') : '';
  $('sidebar-note').textContent = catalog.length ? t('sidebar.note', { count: tn('count.rating', catalog.length) }) : '';
  $('intro-actions').hidden = !isAdmin;
  $('add-section').hidden = !isAdmin;
  $('upload').hidden = !isAdmin;
  $('rename-section').hidden = $('add-subsection').hidden = !isAdmin || !current;
  $('rename-section').textContent = active ? t('btn.renameTopic') : t('btn.renameSection');
  $('delete-current-topic').hidden = !isAdmin || !active;

  const items = current ? [current] : catalog;
  const rows = [];
  let count = 0;
  for (const item of items) {
    const topics = [];
    for (const topic of item.topics) {
      const [id, , parent] = topic;
      if (current && !query && (parent ?? null) !== (active?.[0] ?? null) && id !== active?.[0]) continue;
      const files = documents.filter(doc => doc.section === item.id && doc.topic === id);
      const broadMatch = matches(item.number, item.name, item.name_en, topic[4], topic[1], topic[3]);
      const shown = broadMatch ? files : files.filter(doc => matches(doc.title, doc.title_en));
      if (!broadMatch && !shown.length) continue;
      topics.push({ id, topic, files: shown });
    }
    if (!current) {
      if (!topics.length && query) continue;
      count++;
      const meta = query ? tn('count.subMatch', topics.length) : tn('count.sub', item.topics.length);
      const secRenameBtn = isAdmin ? `<div class="row-actions"><button class="rename" type="button" data-rename-section="${escape(item.id)}" aria-label="${escape(t('btn.renameLabel', { name: sectionFullLabel(item) }))}">${escape(t('btn.rename'))}</button></div>` : '';
      rows.push(`<div class="section-row" style="--i:${rows.length}"><a class="row-link" href="#${item.id}"><span class="card-icon">${icon(item.icon)}</span><span class="card-body"><span class="indicator-pill">${escape(item.number)}</span><strong>${escape(sectionName(item))}</strong><span class="row-meta">${meta}</span></span><span class="card-arrow">${icon('arrow')}</span></a>${secRenameBtn}</div>`);
      continue;
    }
    if (!topics.length) continue;
    count += topics.filter(entry => entry.id !== active?.[0]).length;
    for (const { id, topic, files } of topics) {
      const label = topicName(topic);
      const fullLabel = topicFullLabel(topic);
      const numBadge = topic[4] ? `<span class="indicator-number">${escape(topic[4])}</span> ` : '';
      let content = '';
      for (const file of files) {
        const date = new Intl.DateTimeFormat(t('locale'), { dateStyle: 'medium' }).format(new Date(file.uploaded));
        const title = docTitle(file);
        const delPdfBtn = isAdmin ? `<button type="button" class="danger-btn" data-delete-pdf="${escape(file.key)}" aria-label="${escape(t('btn.deletePdfLabel', { title }))}">${escape(t('btn.deletePdf'))}</button>` : '';
        content += `<div class="doc"><div><strong>${escape(title)}</strong><p>PDF · ${date}</p></div><div class="doc-actions"><a class="open-pdf" href="${escape(file.url)}" target="_blank" rel="noopener noreferrer" data-read="${escape(file.key)}" aria-label="${escape(t('btn.openPdfLabel', { title }))}">${escape(t('btn.openPdf'))}</a>${delPdfBtn}</div></div>`;
      }
      if (!content) {
        const message = documentsFailed ? t('doc.failed') : query ? t('doc.noMatch') : t('doc.none');
        content = `<p>${escape(message)}</p>`;
      }
      const actions = isAdmin ? `<div class="topic-actions"><button class="rename" type="button" data-topic="${escape(id)}" aria-label="${escape(t('btn.renameLabel', { name: fullLabel }))}">${escape(t('btn.rename'))}</button><button class="danger-btn" type="button" data-delete-topic="${escape(id)}" aria-label="${escape(t('btn.deleteSubLabel', { name: fullLabel }))}">${escape(t('btn.deleteSub'))}</button></div>` : '';
      const self = id === active?.[0];
      const heading = self ? escape(t('doc.thisTopic')) : `<a class="topic-link" href="${escape(topicHref(item.id, id))}">${numBadge}${escape(label)}</a>`;
      const childCount = item.topics.filter(([, , parent]) => parent === id).length;
      const path = query ? topicPath(item, id).slice(0, -1).map(entry => topicFullLabel(entry)).join(' / ') : '';
      const docCount = files.length ? `<p>${escape(tn('doc.count', files.length))}</p>` : '';
      rows.push(`<article class="topic" style="--i:${rows.length}"><div class="topic-head"><h3>${heading}</h3>${self ? '' : actions}</div>${path ? `<p class="topic-path">${escape(path)}</p>` : ''}${!self && childCount ? `<p>${escape(tn('count.sub', childCount))}</p>` : ''}${!self ? docCount : ''}${content}</article>`);
    }
  }
  $('count').textContent = ready ? tn(current ? 'count.sub' : 'count.indicator', count) : '';
  const resultsEl = $('results');
  resultsEl.classList.toggle('is-grid', !current && rows.length > 0);
  resultsEl.classList.toggle('is-list', Boolean(current) && rows.length > 0);
  resultsEl.innerHTML = rows.join('') || `<p class="empty">${escape(ready ? t('results.none') : t('results.loading'))}</p>`;
  renderQueue();
}
async function loadDocuments() {
  documents = [];
  documentsFailed = false;
  try {
    ({ documents } = await api('/api/documents'));
  } catch (cause) {
    documentsFailed = true;
    $('notice').textContent = cause.message;
  }
}
window.addEventListener('hashchange', () => {
  search.value = '';
  render();
  $('main').focus();
});
search.addEventListener('input', render);
for (const dialog of document.querySelectorAll('dialog')) dialog.querySelector('.close').addEventListener('click', () => dialog.close());

for (const button of document.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => {
    setLang(button.dataset.lang);
    $('notice').textContent = '';
    render();
    if ($('upload-dialog').open) fillSections(sectionField.value, topicField.value);
    if ($('login').open) fillLoginText();
  });
}

function fillLoginText() {
  $('login-title').textContent = setupAvailable ? t('account.setup') : t('account.login');
  $('login-description').textContent = setupAvailable ? t('login.descSetup') : t('login.desc');
  $('login-form').querySelector('[type=submit]').textContent = setupAvailable ? t('login.create') : t('login.submit');
}
$('account').addEventListener('click', async () => {
  if (!user) {
    const form = $('login-form');
    form.querySelector('.form-error').textContent = '';
    fillLoginText();
    $('setup-field').hidden = !setupAvailable;
    form.elements.setup_key.disabled = !setupAvailable;
    form.elements.setup_key.required = setupAvailable;
    form.elements.password.autocomplete = setupAvailable ? 'new-password' : 'current-password';
    $('login').showModal();
    return;
  }
  try {
    ({ csrf } = await api('/api/logout', { method: 'POST', body: '{}' }));
    user = null;
    $('notice').textContent = t('loggedOut');
    render();
  } catch (cause) {
    $('notice').textContent = cause.message;
  }
});
function bind(form, submit) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    const message = form.querySelector('.form-error');
    button.disabled = true;
    message.textContent = '';
    try {
      await submit(new FormData(form));
    } catch (cause) {
      message.textContent = cause.message;
    } finally {
      button.disabled = false;
    }
  });
}
bind($('login-form'), async data => {
  ({ user, csrf } = await api(setupAvailable ? '/api/setup' : '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.fromEntries(data)),
  }));
  setupAvailable = false;
  $('login').close();
  $('login-form').reset();
  $('notice').textContent = '';
  await loadDocuments();
  render();
});

// ---- Add section / Rename / add subsection (with Numbers + Tamil & English names)
const renameForm = $('rename-form');
let renameTarget;
const renameSubmit = renameForm.querySelector('[type=submit]');

function nextSubsectionNumber(secObj, parentTopic) {
  const parentId = parentTopic?.[0] ?? null;
  const siblings = secObj.topics.filter(([, , p]) => (p ?? null) === parentId);
  const basePrefix = parentTopic
    ? (parentTopic[4] || '')
    : (String(secObj.number || '').replace(/^0+/, '') || '1');
  return basePrefix ? `${basePrefix}.${siblings.length + 1}` : String(siblings.length + 1);
}

function openRename(topicId, targetSectionObj) {
  const current = targetSectionObj || section();
  if (!current || user?.role !== 'admin') return;
  const topic = current.topics.find(([id]) => id === topicId);
  if (topicId !== undefined && !topic) return;
  renameTarget = { section: current.id, topic: topicId };
  $('rename-title').textContent = topic ? t('rename.titleTopic') : t('rename.titleSection');
  renameSubmit.textContent = t('rename.save');
  renameForm.elements.number.value = topic ? (topic[4] ?? '') : (current.number ?? '');
  renameForm.elements.name.value = topic?.[1] ?? current.name ?? '';
  renameForm.elements.name_en.value = topic ? (topic[3] ?? '') : (current.name_en ?? '');
  renameForm.querySelector('.form-error').textContent = '';
  $('rename-dialog').showModal();
  renameForm.elements[getLang() === 'en' ? 'name_en' : 'name'].select();
}
$('add-section').addEventListener('click', () => {
  if (user?.role !== 'admin') return;
  renameTarget = { addSection: true };
  $('rename-title').textContent = t('rename.titleAddSection');
  renameSubmit.textContent = t('rename.addSectionBtn');
  renameForm.reset();
  renameForm.elements.number.value = String(catalog.length + 1).padStart(2, '0');
  renameForm.querySelector('.form-error').textContent = '';
  $('rename-dialog').showModal();
  renameForm.elements[getLang() === 'en' ? 'name_en' : 'name'].focus();
});
$('rename-section').addEventListener('click', () => openRename(activeTopic()?.[0]));
$('add-subsection').addEventListener('click', () => {
  const current = section();
  if (!current || user?.role !== 'admin') return;
  const active = activeTopic();
  renameTarget = { section: current.id, parent: active?.[0], add: true };
  $('rename-title').textContent = t('rename.titleAdd');
  renameSubmit.textContent = t('rename.add');
  renameForm.reset();
  renameForm.elements.number.value = nextSubsectionNumber(current, active);
  renameForm.querySelector('.form-error').textContent = '';
  $('rename-dialog').showModal();
  renameForm.elements[getLang() === 'en' ? 'name_en' : 'name'].focus();
});

async function deleteSubsection(sectionId, topicId, redirectToParent) {
  if (!confirm(t('confirm.deleteSub'))) return;
  try {
    await api('/api/delete-subsection', jsonPost({ section: sectionId, topic: topicId }));
    ({ catalog } = await api('/api/session'));
    await loadDocuments();
    $('notice').textContent = t('delete.subDone');
    if (redirectToParent) {
      const parentId = activeTopic()?.[2];
      location.hash = topicHref(sectionId, parentId);
    }
    render();
  } catch (cause) {
    $('notice').textContent = cause.message;
  }
}

$('delete-current-topic').addEventListener('click', () => {
  const current = section();
  const active = activeTopic();
  if (current && active) deleteSubsection(current.id, active[0], true);
});

$('results').addEventListener('click', async event => {
  const secRenameBtn = event.target.closest('button[data-rename-section]');
  if (secRenameBtn) {
    const targetSec = catalog.find(s => s.id === secRenameBtn.dataset.renameSection);
    if (targetSec) openRename(undefined, targetSec);
    return;
  }
  const button = event.target.closest('button[data-topic]');
  if (button) {
    openRename(button.dataset.topic);
    return;
  }
  const delTopicBtn = event.target.closest('button[data-delete-topic]');
  if (delTopicBtn) {
    const current = section();
    if (current) await deleteSubsection(current.id, delTopicBtn.dataset.deleteTopic, false);
    return;
  }
  const delPdfBtn = event.target.closest('button[data-delete-pdf]');
  if (delPdfBtn) {
    if (!confirm(t('confirm.deletePdf'))) return;
    delPdfBtn.disabled = true;
    try {
      await api('/api/delete-pdf', jsonPost({ key: delPdfBtn.dataset.deletePdf }));
      await loadDocuments();
      $('notice').textContent = t('delete.pdfDone');
      render();
    } catch (cause) {
      $('notice').textContent = cause.message;
      delPdfBtn.disabled = false;
    }
  }
});

const jsonPost = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
bind(renameForm, async data => {
  const target = renameTarget;
  const payload = {
    number: String(data.get('number')).trim(),
    name: String(data.get('name')).trim(),
    name_en: String(data.get('name_en')).trim(),
  };
  if (target.addSection) {
    const { section: createdSec } = await api('/api/sections', jsonPost(payload));
    catalog.push(createdSec);
    $('rename-dialog').close();
    $('notice').textContent = t('rename.addSectionDone');
    search.value = '';
    render();
    $('add-section').focus();
    return;
  }
  if (target.add) {
    const res = await api('/api/subsections', jsonPost({ section: target.section, parent: target.parent, ...payload }));
    if (res.catalog) catalog = res.catalog;
    else catalog.find(entry => entry.id === target.section).topics.push(res.topic);
    $('rename-dialog').close();
    $('notice').textContent = t('rename.addDone');
    search.value = '';
    render();
    $('add-subsection').focus();
    return;
  }
  await api('/api/labels', jsonPost({ ...target, ...payload }));
  ({ catalog } = await api('/api/session'));
  $('rename-dialog').close();
  $('notice').textContent = target.topic === undefined ? t('rename.sectionDone') : t('rename.topicDone');
  search.value = '';
  render();
  if (target.topic === undefined || target.topic === activeTopic()?.[0]) {
    if (!$('rename-section').hidden) $('rename-section').focus();
  } else {
    $('results').querySelector(`button[data-topic="${CSS.escape(target.topic)}"]`)?.focus();
  }
});

$('results').addEventListener('click', async event => {
  const link = event.target.closest('a[data-read]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const file = documents.find(item => item.key === link.dataset.read);
  if (!file) return;
  event.preventDefault();
  try {
    const { openBook } = await import('./reader.js?v=19');
    openBook(file);
  } catch {
    $('notice').textContent = t('reader.loadFail');
  }
});

// ---- Upload: several PDFs at once, each with its own Tamil / English title
const MAX_FILES = 20;
const uploadForm = $('upload-form');
const sectionField = uploadForm.elements.section;
const topicField = uploadForm.elements.topic;
const fileInput = uploadForm.elements.file;
const uploadStatus = $('upload-status');
let queue = [];

function updateTopics(keep) {
  const item = catalog.find(entry => entry.id === sectionField.value);
  const options = (item?.topics ?? []).map(([id]) => [
    topicPath(item, id).map(topic => topicFullLabel(topic)).join(' / '), id,
  ]);
  options.sort(([left], [right]) => left.localeCompare(right, getLang() === 'en' ? 'en' : 'ta', { numeric: true }));
  topicField.replaceChildren(...options.map(([label, id]) => new Option(label, id)));
  if (keep && options.some(([, id]) => id === keep)) topicField.value = keep;
  else if (section()?.id === item?.id && activeTopic()) topicField.value = activeTopic()[0];
}
function fillSections(keepSection, keepTopic) {
  sectionField.replaceChildren(...catalog.map(item => new Option(sectionFullLabel(item), item.id)));
  sectionField.value = keepSection || section()?.id || catalog[0]?.id || '';
  updateTopics(keepTopic);
}
sectionField.addEventListener('change', () => updateTopics());

function renderQueue() {
  const list = $('file-list');
  const n = queue.length;
  $('file-caption').textContent = n === 0 ? t('upload.choose') : n === 1 ? t('upload.chosenOne') + ' · ' + t('upload.addMore') : t('upload.chosen', { n }) + ' · ' + t('upload.addMore');
  $('upload-submit').textContent = n > 1 ? t('upload.submitN', { n }) : t('upload.submitOne');
  list.replaceChildren(...queue.map((item, index) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="file-name"><span>${escape(item.file.name)}</span><button type="button" class="rename" data-remove="${index}" aria-label="${escape(t('upload.removeLabel', { name: item.file.name }))}">${escape(t('upload.remove'))}</button></div>` +
      `<div class="file-titles"><label>${escape(t('upload.docTitle'))}<input data-field="title" data-index="${index}" maxlength="120" lang="ta" value="${escape(item.title)}"></label>` +
      `<label>${escape(t('upload.docTitleEn'))}<input data-field="titleEn" data-index="${index}" maxlength="120" lang="en" value="${escape(item.titleEn)}"></label></div>`;
    return li;
  }));
}
$('file-list').addEventListener('input', event => {
  const input = event.target.closest('input[data-field]');
  if (input) queue[Number(input.dataset.index)][input.dataset.field] = input.value;
});
$('file-list').addEventListener('click', event => {
  const button = event.target.closest('button[data-remove]');
  if (!button) return;
  queue.splice(Number(button.dataset.remove), 1);
  renderQueue();
});
fileInput.addEventListener('change', async () => {
  const message = uploadForm.querySelector('.form-error');
  message.textContent = '';
  const problems = [];
  for (const file of fileInput.files) {
    if (queue.length >= MAX_FILES) break;
    if (queue.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
    if (!file.size || !await file.slice(0, 5).text().then(prefix => prefix === '%PDF-')) {
      problems.push(t('upload.badPdf', { name: file.name }));
      continue;
    }
    if (file.size > 20 * 1024 * 1024) {
      problems.push(t('upload.tooBig', { name: file.name }));
      continue;
    }
    queue.push({ file, title: file.name.replace(/\.pdf$/i, '').slice(0, 120), titleEn: '' });
  }
  fileInput.value = '';
  message.textContent = problems.join(' ');
  renderQueue();
});

$('upload').addEventListener('click', () => {
  uploadForm.reset();
  queue = [];
  uploadForm.querySelector('.form-error').textContent = '';
  uploadStatus.textContent = '';
  fillSections();
  renderQueue();
  $('upload-dialog').showModal();
});

async function uploadOne(item, data, position, total) {
  const metadata = {
    section: data.get('section'), topic: data.get('topic'),
    title: item.title.trim(), title_en: item.titleEn.trim(), size: item.file.size,
  };
  const signature = JSON.stringify(metadata);
  try {
    if (item.pending?.signature !== signature) {
      uploadStatus.textContent = t('upload.progress', { i: position, n: total, name: item.file.name });
      const { key, uploadUrl } = await api('/api/begin-upload', jsonPost(metadata));
      const payload = new FormData();
      payload.append('cacheControl', '3600');
      payload.append('', new Blob([item.file], { type: 'application/pdf' }), 'document.pdf');
      const response = await fetch(uploadUrl, { method: 'PUT', headers: { 'x-upsert': 'false' }, body: payload, credentials: 'omit' });
      if (!response.ok) {
        throw new Error(response.status === 413 || response.status === 400 ? t('upload.rejected') : t('upload.putFailed'));
      }
      item.pending = { signature, key };
    }
    uploadStatus.textContent = t('upload.verifying');
    await api('/api/finish-upload', jsonPost({ key: item.pending.key }));
    item.pending = null;
  } catch (cause) {
    item.pending = null;
    throw cause;
  }
}
bind(uploadForm, async data => {
  if (!queue.length) throw new Error(t('upload.needFile'));
  if (queue.some(item => !item.title.trim() && !item.titleEn.trim())) throw new Error(t('upload.needTitle'));
  const batch = [...queue];
  const failed = [];
  let uploaded = 0;
  let lastError;
  for (const [index, item] of batch.entries()) {
    try {
      await uploadOne(item, data, index + 1, batch.length);
      uploaded++;
      queue.splice(queue.indexOf(item), 1);
    } catch (cause) {
      failed.push(item.file.name);
      lastError = cause;
    }
  }
  uploadStatus.textContent = '';
  if (uploaded) {
    search.value = '';
    await loadDocuments();
    if (section()?.id !== data.get('section') || activeTopic()?.[0] !== data.get('topic')) {
      location.hash = topicHref(data.get('section'), data.get('topic'));
    }
    render();
  }
  if (failed.length) {
    throw new Error(uploaded ? t('upload.partial', { ok: uploaded, failed: failed.join(', ') }) + ' ' + lastError.message : lastError.message);
  }
  $('upload-dialog').close();
  $('notice').textContent = uploaded === 1 ? t('upload.done') : t('upload.doneN', { n: uploaded });
});

applyStatic();
render();
try {
  ({ catalog, user, csrf, setupAvailable } = await api('/api/session'));
  await loadDocuments();
  ready = true;
  render();
} catch (cause) {
  $('notice').textContent = cause.message;
  $('results').innerHTML = `<p class="empty">${escape(t('results.reload'))}</p>`;
}
