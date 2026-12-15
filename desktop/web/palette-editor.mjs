const DEFAULT = ['#7650c9', '#b79be8', '#f0d8ff'];
const clamp = (n) => Math.min(1, Math.max(0, n));
const angle = (h) => ((h % 360) + 360) % 360;

export function hsvToHex(h, s, v) {
  const channel = (n) => {
    const k = (n + angle(h) / 60) % 6;
    return Math.round(255 * clamp(v) * (1 - clamp(s) * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16).padStart(2, '0');
  };
  return '#' + channel(5) + channel(3) + channel(1);
}

export function hexToHsv(value) {
  if (!/^#?[\da-f]{6}$/i.test(value)) return null;
  const h = value.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const hue = !d ? 0 : v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return { h: angle(hue * 60), s: v ? d / v : 0, v };
}

export function wheelPoint(x, y) {
  return { h: angle(Math.atan2(x, -y) * 180 / Math.PI), s: clamp(Math.hypot(x, y)) };
}

export function makePaletteEditor(save) {
  function make(tag, cls, label) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (label) e.setAttribute('aria-label', label);
    return e;
  }
  const element = make('div', 'palette-editor');
  element.hidden = true;
  const wheel = make('div', 'palette-wheel');
  wheel.setAttribute('aria-hidden', 'true');
  const marker = make('i', 'palette-marker');
  wheel.append(marker);
  const strip = make('div', 'palette-strip', 'Три цвета палитры');
  const fields = make('div', 'palette-fields');
  const native = make('input', 'palette-native', 'Выбрать цвет стандартным редактором');
  native.type = 'color';
  const hex = make('input', 'palette-hex', 'HEX-код цвета');
  hex.type = 'text';
  hex.maxLength = 7;
  hex.spellcheck = false;
  const tone = make('input', '', 'Светлота выбранного цвета');
  tone.type = 'range';
  tone.min = 0;
  tone.max = 100;
  const label = make('label', 'palette-tone');
  label.append('Светлота цвета', tone);
  fields.append(native, hex);
  const heading = make('p', 'palette-caption');
  heading.textContent = 'Выбери цвет на полосе, затем настрой его на круге.';
  element.append(heading, wheel, strip, fields, label);
  let colors = DEFAULT.slice();
  let selected = 0;
  let hsv = hexToHsv(colors[0]);
  let pointer = null;
  let timer = null;
  const slots = ['Основной', 'Средний', 'Акцент'].map((name, i) => {
    const b = make('button', 'palette-stop');
    b.type = 'button';
    const swatch = make('span', 'palette-chip');
    b.append(swatch, name);
    b.addEventListener('click', () => {
      selected = i;
      hsv = hexToHsv(colors[i]);
      paint();
    });
    strip.append(b);
    return [b, swatch];
  });
  function paint() {
    const rad = hsv.h * Math.PI / 180;
    marker.style.left = (50 + 50 * Math.sin(rad) * hsv.s) + '%';
    marker.style.top = (50 - 50 * Math.cos(rad) * hsv.s) + '%';
    marker.style.background = colors[selected];
    wheel.style.setProperty('--wheel-shade', String(1 - hsv.v));
    slots.forEach(([b, swatch], i) => {
      b.setAttribute('aria-pressed', String(i === selected));
      swatch.style.background = colors[i];
    });
    native.value = colors[selected];
    if (document.activeElement !== hex) hex.value = colors[selected];
    tone.value = String(Math.round(hsv.v * 100));
    tone.style.setProperty('--v', tone.value + '%');
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    save(colors.slice());
  }
  function edit(next, commit = false) {
    hsv = next;
    colors[selected] = hsvToHex(hsv.h, hsv.s, hsv.v);
    paint();
    if (commit) flush();
    else if (timer === null) timer = setTimeout(flush, 75);
  }
  function drag(e) {
    const r = wheel.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const point = wheelPoint((e.clientX - r.left) * 2 / r.width - 1, (e.clientY - r.top) * 2 / r.height - 1);
    edit({ ...hsv, ...point });
  }
  wheel.addEventListener('pointerdown', (e) => {
    if (pointer !== null || e.button !== 0) return;
    e.preventDefault();
    pointer = e.pointerId;
    wheel.setPointerCapture(pointer);
    drag(e);
  });
  wheel.addEventListener('pointermove', (e) => {
    if (pointer === e.pointerId) drag(e);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    wheel.addEventListener(event, (e) => {
      if (pointer !== e.pointerId) return;
      pointer = null;
      flush();
    });
  }
  tone.addEventListener('input', () => edit({ ...hsv, v: Number(tone.value) / 100 }));
  tone.addEventListener('change', () => flush());
  native.addEventListener('change', () => {
    const next = hexToHsv(native.value);
    if (next) edit(next, true);
  });
  const commitHex = () => {
    const next = hexToHsv(hex.value.trim());
    hex.setAttribute('aria-invalid', String(!next));
    if (next) {
      edit(next, true);
      hex.value = colors[selected];
    }
  };
  hex.addEventListener('change', commitHex);
  hex.addEventListener('input', () => hex.removeAttribute('aria-invalid'));
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); hex.blur(); } });
  paint();
  return {
    element,
    update(s) {
      element.hidden = s.palette !== 'custom';
      if (timer !== null || pointer !== null || !Array.isArray(s.customPalette)) return;
      const next = s.customPalette;
      if (next[selected] !== colors[selected]) hsv = hexToHsv(next[selected]) || hsv;
      colors = next.slice();
      paint();
    },
  };
}
