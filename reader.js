import {createCurl} from './page-curl.js?v=19';
import { t } from './i18n.js';
const byId = id => document.getElementById(id);
const dialog = byId('reader');
const stage = byId('book-stage');
const scroll = byId('book-viewport');
const zoomOut = byId('book-zoom-out');
const zoomIn = byId('book-zoom-in');
const fit = byId('book-fit');
const fitPage = byId('book-fit-page');
const fitHeight = byId('book-fit-height');
const menu = byId('book-menu');
const menuButton = byId('book-menu-button');

function setMenu(open) {
  menu.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
}
const zoomLevels = [100, 125, 150, 200, 300];
const wideReader = matchMedia('(min-width: 1000px) and (min-aspect-ratio: 5/4)');
let touch;
const status = byId('book-status');

function report(message, visible = false) {
  status.textContent = message;
  status.classList.toggle('reader-sr-only', !visible);
  byId('book-menu-page').textContent = message;
}

const previous = byId('book-prev');
const next = byId('book-next');
const pdfBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/';
let book;
let loadLibrary;

function pageCount(current, start) {
  if (start === 1) return 1;
  return Math.min(current.step, current.pdf.numPages - start + 1);
}

function adjacentPage(current, direction) {
  return direction > 0
    ? current.page + pageCount(current, current.page)
    : Math.max(1, current.page - current.step);
}

function updateControls() {
  previous.disabled = !book?.pdf || book.busy || book.page <= 1;
  next.disabled = !book?.pdf || book.busy || adjacentPage(book, 1) > book.pdf.numPages;
  const disabled = !book?.pdf || book.busy;
  zoomOut.disabled = disabled || book.zoom === 0;
  fit.disabled = fitPage.disabled = fitHeight.disabled = disabled;
  fitPage.setAttribute('aria-pressed', String(book?.fit === 'page' && !book.zoom));
  fit.setAttribute('aria-pressed', String(book?.fit === 'width' && !book.zoom));
  fitHeight.setAttribute('aria-pressed', String(book?.fit === 'height' && !book.zoom));
  zoomIn.disabled = disabled || book.zoom === zoomLevels.length - 1;

}

async function renderSpread(current, number) {
  const pages = [];
  for (let index = number; index < number + pageCount(current, number); index++) {
    const pdfPage = await current.pdf.getPage(index);
    pages.push({ pdfPage, number: index, viewport: pdfPage.getViewport({ scale: 1 }) });
  }
  const gutter = parseFloat(getComputedStyle(scroll).paddingLeft) || 0;
  const width = Math.max(1, scroll.clientWidth - 2 * gutter);
  const height = Math.max(1, scroll.clientHeight - 2 * gutter);
  const naturalWidth = pages.reduce((sum, { viewport }) => sum + viewport.width, 0);
  const naturalHeight = Math.max(...pages.map(({ viewport }) => viewport.height));
  const mode = current.fit;
  const solo = current.step === 2 && pages.length === 1 && current.pdf.numPages > 1;
  const widthScale = width / (solo && mode === 'page' ? naturalWidth * 2 : naturalWidth);
  const heightScale = height / naturalHeight;
  const base = mode === 'height' ? heightScale : mode === 'width' ? widthScale : Math.min(widthScale, heightScale);
  const displayScale = base * zoomLevels[current.zoom] / 100;
  const density = Math.min(devicePixelRatio || 1, 2);
  const sheet = document.createElement('div');
  sheet.className = 'book-sheet' + (pages.length === 2 ? ' spread' : '');

  for (const { pdfPage, number: pageNumber, viewport } of pages) {
    const cssWidth = Math.max(1, Math.floor(viewport.width * displayScale));
    const cssHeight = Math.max(1, Math.floor(viewport.height * displayScale));
    const scale = Math.min(displayScale * density, 4200 / Math.max(viewport.width, viewport.height));
    const fitted = pdfPage.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(fitted.width);
    canvas.height = Math.ceil(fitted.height);
    canvas.style.width = cssWidth + 'px';
    canvas.style.height = cssHeight + 'px';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('reader.pageLabel', { n: pageNumber }));
    const task = pdfPage.render({ canvas, viewport: fitted });
    current.render = task;
    try {
      await task.promise;
    } finally {
      current.render = null;
      pdfPage.cleanup();
    }
    const paper = document.createElement('div');
    paper.className = 'book-paper';
    paper.append(canvas);
    sheet.append(paper);
  }
  return sheet;
}

function showSpread(sheet) {
  stage.replaceChildren(sheet);
  scroll.classList.toggle('book-pan', scroll.scrollWidth > scroll.clientWidth + 1);
}

function reportSpread(current) {
  const end = current.page + pageCount(current, current.page) - 1;
  report(end === current.page
    ? t('reader.one', { total: current.pdf.numPages, page: current.page })
    : t('reader.range', { total: current.pdf.numPages, page: current.page, end }));
}

const clamp = value => Math.max(0, Math.min(1, value));

async function turn(direction, gesture = null) {
  const current = book;
  if (!current?.pdf || current.busy) return;
  const target = adjacentPage(current, direction);
  if (target === current.page || target < 1 || target > current.pdf.numPages) return;
  current.busy = true;
  updateControls();
  let curl;
  try {
    const incoming = await renderSpread(current, target);
    if (book !== current) return;
    const hasRoom = scroll.scrollWidth <= scroll.clientWidth + 1 && scroll.scrollHeight <= scroll.clientHeight + 1;
    if (hasRoom && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      curl = createCurl(scroll, stage, stage.firstElementChild, incoming, direction, current.step === 2);
      current.curl = curl;
    }
    let displayed = 0;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const paint = progress => {
      displayed = progress;
      curl.draw(progress, gesture?.grip ?? .82);
    };
    if (gesture && gesture.commit === undefined) {
      if (!curl) await gesture.release;
      else {
        let last = performance.now();
        while (book === current && gesture.commit === undefined) {
          const now = await frame();
          if (book !== current) return;
          const limit = Math.min(40, Math.max(0, now-last))/680;
          last = now;
          const delta = gesture.progress-displayed;
          if (Math.abs(delta) > .0001) paint(displayed + Math.sign(delta)*Math.min(limit,Math.abs(delta)));
        }
      }
    }
    if (book !== current) return;
    const finish = gesture?.commit === false ? 0 : 1;
    const initial = displayed;
    if (curl && initial !== finish) {
      const distance = Math.abs(finish-initial);
      const duration = gesture ? Math.max(280, 1350*Math.sqrt(distance)) : 1600;
      let elapsed = 0;
      let last = performance.now();
      while (elapsed < duration) {
        const now = await frame();
        if (book !== current) return;
        elapsed += Math.min(50, Math.max(0, now-last));
        last = now;
        const t = clamp(elapsed/duration);
        paint(initial + (finish-initial)*t*t*(3-2*t));
      }
    }
    if (book !== current || !finish) return;
    showSpread(incoming);
    scroll.scrollTo(0, 0);
    current.page = target;
    reportSpread(current);
    // Allow the destination PDF canvas to paint underneath the final curl frame.
    if (curl) {
      await frame();
      if (book === current) await frame();
    }
  } catch {
    if (book === current) report(t('reader.pageFail'), true);
  } finally {
    if (current.curl === curl) {
      curl?.remove();
      current.curl = null;
    }
    if (book === current) {
      current.busy = false;
      updateControls();
    }
  }
}

function applyZoom(current) {
  scroll.classList.toggle('book-zoomed', current.zoom !== 0);
}

async function changeZoom(level, mode = book?.fit, redraw = false) {
  const current = book;
  if (!current?.pdf || current.busy || level < 0 || level >= zoomLevels.length || (!redraw && level === current.zoom && mode === current.fit)) return;
  const oldZoom = current.zoom;
  const oldFit = current.fit;
  const oldStep = current.step;
  const oldPage = current.page;
  current.step = wideReader.matches ? 2 : 1;
  if (current.step === 2 && current.page > 1 && current.page % 2 === 1) current.page--;

  const horizontal = (scroll.scrollLeft + scroll.clientWidth / 2) / stage.clientWidth;
  const vertical = scroll.scrollTop / Math.max(stage.clientHeight, 1);
  current.zoom = level;
  current.fit = mode;
  current.busy = true;
  updateControls();
  applyZoom(current);
  try {
    const canvas = await renderSpread(current, current.page);
    if (book !== current) return;
    showSpread(canvas);
    scroll.scrollLeft = stage.clientWidth * horizontal - scroll.clientWidth / 2;
    scroll.scrollTop = stage.clientHeight * vertical;
    reportSpread(current);
  } catch {
    if (book !== current) return;
    current.zoom = oldZoom;
    current.fit = oldFit;
    current.step = oldStep;
    current.page = oldPage;
    applyZoom(current);
  } finally {
    if (book === current) {
      current.busy = false;
      updateControls();
    }
  }
}

zoomOut.addEventListener('click', () => changeZoom(book.zoom - 1));
zoomIn.addEventListener('click', () => changeZoom(book.zoom + 1));
fit.addEventListener('click', () => changeZoom(0, 'width'));
fitPage.addEventListener('click', () => changeZoom(0, 'page'));
fitHeight.addEventListener('click', () => changeZoom(0, 'height'));
menuButton.addEventListener('click', () => setMenu(menu.hidden));
scroll.addEventListener('pointerdown', () => setMenu(false));
let resizeTimer;
let lastSize;
new ResizeObserver(() => {
  const size = scroll.clientWidth + 'x' + scroll.clientHeight;
  if (size === lastSize || !dialog.open || !book?.pdf) return;
  clearTimeout(resizeTimer);
  const refresh = () => {
    if (!dialog.open || !book?.pdf) return;
    if (book.busy) {
      resizeTimer = setTimeout(refresh, 100);
      return;
    }
    lastSize = scroll.clientWidth + 'x' + scroll.clientHeight;
    changeZoom(book.zoom, book.fit, true);
  };
  resizeTimer = setTimeout(refresh, 120);
}).observe(scroll);
function finishGesture(commit) {
  if (!touch) return;
  const gesture = touch;
  touch = null;
  gesture.commit = commit;
  gesture.resolve();
  if (scroll.hasPointerCapture(gesture.id)) scroll.releasePointerCapture(gesture.id);
  scroll.classList.remove('dragging');
}

scroll.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || !book?.pdf || book.busy || touch ||
      book.zoom || scroll.scrollWidth > scroll.clientWidth + 1 || !stage.contains(event.target)) return;
  const rect = stage.getBoundingClientRect();
  const direction = event.clientX >= rect.left + rect.width / 2 ? 1 : -1;
  const target = adjacentPage(book, direction);
  if (target === book.page || target > book.pdf.numPages) return;
  const gesture = {id:event.pointerId, startX:event.clientX, direction, progress:0,
    distance:Math.max(1, rect.width * (stage.querySelector('.spread') ? .88 : .9)),
    grip:clamp((event.clientY-rect.top)/rect.height), top:rect.top, height:rect.height};
  gesture.release = new Promise(resolve => { gesture.resolve = resolve; });
  touch = gesture;
  scroll.setPointerCapture(event.pointerId);
  scroll.classList.add('dragging');
  turn(direction, gesture);
});
function trackGesture(event) {
  if (!touch || touch.id !== event.pointerId) return;
  touch.progress = clamp((touch.startX-event.clientX)*touch.direction/touch.distance);
  touch.grip = clamp((event.clientY-touch.top)/touch.height);
}
scroll.addEventListener('pointermove', trackGesture);
scroll.addEventListener('pointerup', event => {
  if (touch?.id !== event.pointerId) return;
  trackGesture(event);
  finishGesture(touch.progress >= .24);
});
for (const name of ['pointercancel','lostpointercapture']) {
  scroll.addEventListener(name, event => {
    if (touch?.id === event.pointerId) finishGesture(false);
  });
}

previous.addEventListener('click', () => turn(-1));
next.addEventListener('click', () => turn(1));
document.addEventListener('keydown', event => {
  if (!dialog.open) return;
  if (event.key === 'Escape' && !menu.hidden) {
    event.preventDefault();
    setMenu(false);
    menuButton.focus();
    return;
  }
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  turn(event.key === 'ArrowRight' ? 1 : -1);
});
dialog.addEventListener('close', () => {
  const closed = book;
  book = null;
  clearTimeout(resizeTimer);
  setMenu(false);
  finishGesture(false);
  closed?.curl?.remove();
  if (closed) closed.curl = null;
  scroll.hidden = true;
  closed?.render?.cancel();
  closed?.loading?.destroy().catch(() => {});
  stage.replaceChildren();
  stage.hidden = true;
  updateControls();
});

export async function openBook(file) {
  if (dialog.open) return;
  const current = { page: 1, zoom: 0, fit: 'page', step: wideReader.matches ? 2 : 1, busy: true };
  book = current;
  byId('reader-title').textContent = file.title;
  byId('book-source').href = file.url;
  report(t('reader.loading'), true);
  stage.hidden = false;
  scroll.hidden = false;
  applyZoom(current);
  setMenu(false);
  dialog.showModal();
  scroll.scrollTo(0, 0);
  updateControls();
  try {
    loadLibrary ??= import(pdfBase + 'build/pdf.min.mjs').catch(error => {
      loadLibrary = null;
      throw error;
    });
    const pdfjs = await loadLibrary;
    if (book !== current) return;
    pdfjs.GlobalWorkerOptions.workerSrc = pdfBase + 'build/pdf.worker.min.mjs';
    current.loading = pdfjs.getDocument({
      url: file.bookUrl || file.url,
      withCredentials: false,
      isEvalSupported: false,
      cMapUrl: pdfBase + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: pdfBase + 'standard_fonts/',
      wasmUrl: pdfBase + 'wasm/',
    });
    current.pdf = await current.loading.promise;
    const canvas = await renderSpread(current, 1);
    if (book !== current) return;
    showSpread(canvas);
    lastSize = scroll.clientWidth + 'x' + scroll.clientHeight;
    reportSpread(current);
  } catch {
    if (book !== current) return;
    current.pdf = null;
    stage.hidden = true;
    scroll.hidden = true;
    report(t('reader.docFail'), true);
  } finally {
    if (book === current) {
      current.busy = false;
      updateControls();
    }
  }
}
