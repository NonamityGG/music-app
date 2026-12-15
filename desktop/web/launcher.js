import { $, appName, fmt, mediaState } from './common.js';

const api = window.launcher;
let entries = [];
let pins = [];
let ready = false;
let helperError = false;
let favoritesOnly = false;
const search = $('search');
const apps = $('apps');
const notice = $('notice');
const fold = (s) => String(s).toLocaleLowerCase().replaceAll('ё', 'е');
function button(cls, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  if (label) b.setAttribute('aria-label', label);
  return b;
}

function render() {
  const query = fold(search.value.trim());
  const shown = entries.filter((a) => (!favoritesOnly || pins.includes(a.id)) && query.split(/\s+/).every((part) => fold(a.name).includes(part)));
  $('all').setAttribute('aria-pressed', String(!favoritesOnly));
  $('favorites').setAttribute('aria-pressed', String(favoritesOnly));
  $('count').textContent = ready ? String(shown.length) : '';
  const focusTile = document.activeElement?.closest('.app-tile')?.dataset.id;
  const wasFavorite = document.activeElement?.classList.contains('favorite');
  apps.replaceChildren();
  notice.hidden = shown.length > 0;
  notice.textContent = helperError && !ready ? 'Не удалось прочитать ярлыки Windows. Перезапусти лаунчер.' : !ready ? 'Загружаю ярлыки Windows…' :
    query ? 'Ничего не нашлось. Попробуй другое название.' : favoritesOnly ? 'Нажми ☆ рядом с приложением, чтобы закрепить его здесь.' : 'В меню «Пуск» нет ярлыков приложений.';
  for (const a of shown) {
    const tile = document.createElement('article');
    tile.className = 'app-tile';
    tile.dataset.id = a.id;
    const open = button('app-open', 'Открыть ' + a.name);
    const icon = document.createElement('span');
    icon.className = 'app-icon';
    if (a.icon) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = a.icon;
      img.loading = 'lazy';
      icon.append(img);
    } else {
      icon.textContent = a.name.slice(0, 1).toLocaleUpperCase();
    }
    const label = document.createElement('span');
    label.className = 'app-name';
    label.textContent = a.name;
    open.append(icon, label);
    open.addEventListener('click', async () => {
      const error = await api.open(a.id);
      if (error) { notice.hidden = false; notice.textContent = error; }
    });
    const pin = button('favorite', 'В избранное: ' + a.name);
    pin.title = pins.includes(a.id) ? 'Убрать из избранного' : 'В избранное';
    pin.setAttribute('aria-pressed', String(pins.includes(a.id)));
    pin.textContent = pins.includes(a.id) ? '★' : '☆';
    pin.addEventListener('click', async () => {
      const result = await api.pin(a.id);
      if (result) { pins = result; render(); }
      else { notice.hidden = false; notice.textContent = 'Не удалось сохранить избранное.'; }
    });
    tile.append(open, pin);
    apps.append(tile);
    if (focusTile === a.id) (wasFavorite ? pin : open).focus({ preventScroll: true });
  }
}
function catalog(s) {
  if (!s) return;
  entries = s.entries || [];
  pins = s.pins || [];
  ready = s.ready;
  helperError = s.helperError;
  render();
}
search.addEventListener('input', render);
search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); apps.querySelector('.app-open')?.click(); }
});
$('all').addEventListener('click', () => { favoritesOnly = false; render(); });
$('favorites').addEventListener('click', () => { favoritesOnly = true; render(); });
$('refresh').addEventListener('click', () => { api.refresh(); });
$('fullscreen').addEventListener('click', () => api.fullscreen());
$('desktop').addEventListener('click', () => api.desktop());
$('close').addEventListener('click', () => api.close());
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search.focus(); search.select(); }
  else if (e.key === 'F11') { e.preventDefault(); api.fullscreen(); }
  else if (e.key === 'Escape') {
    e.preventDefault();
    if (search.value) { search.value = ''; render(); }
    else api.desktop();
  }
});

const media = mediaState((st) => {
  const active = st.status !== 'none' && !!(st.title || st.artist);
  $('source').textContent = active ? appName(st.app).toLocaleUpperCase() : 'СЕЙЧАС ИГРАЕТ';
  $('signal').classList.toggle('playing', st.status === 'playing');
  $('track').textContent = active ? st.title || 'Без названия' : 'Всё начинается со звука';
  $('artist').textContent = active ? [st.artist, st.album].filter(Boolean).join(' · ') || appName(st.app) : 'Включи музыку в привычном плеере, и она появится здесь.';
  const cover = $('cover');
  const src = active && typeof st.thumb === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(st.thumb) ? st.thumb : '';
  if (src) { if (cover.getAttribute('src') !== src) cover.src = src; }
  else cover.removeAttribute('src');
  cover.hidden = !src;
  $('prev').disabled = !active || !st.canPrev;
  $('next').disabled = !active || !st.canNext;
  $('toggle').disabled = !active;
  $('toggle').textContent = st.status === 'playing' ? 'Ⅱ' : '▶';
  $('toggle').setAttribute('aria-label', st.status === 'playing' ? 'Пауза' : 'Воспроизвести');
  $('timeline').hidden = !active || !(st.dur > 0);
  $('duration').textContent = fmt(st.dur);
});
for (const action of ['prev', 'toggle', 'next']) $(action).addEventListener('click', () => api.media(action));
setInterval(() => {
  if (document.hidden || !media.active()) return;
  const p = media.position();
  $('current').textContent = fmt(p);
  $('progress').style.width = (media.st.dur > 0 ? Math.min(1, p / media.st.dur) * 100 : 0) + '%';
}, 250);
api.onCatalog(catalog);
api.snapshot().then(catalog);
