// Резонанс для ПК: the main process helpers that don't need Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { hexToHsv, hsvToHex, wheelPoint } from '../desktop/web/palette-editor.mjs';

const require = createRequire(import.meta.url);
const lyrics = require('../desktop/lib/lyrics.js');
const colors = require('../desktop/lib/colors.js');
const { stopHost } = require('../desktop/lib/shutdown.js');

test('quit releases the keyboard shortcuts first and waits for the helper to close', async () => {
  const host = new EventEmitter();
  let sent;
  host.stdin = { writable: true, end: (data) => { sent = data.trim().split('\n').map(JSON.parse); } };
  let done = false;
  const stopped = stopHost(host).then((value) => { done = true; return value; });
  assert.deepEqual(sent, [
    { cmd: 'shellHooks', on: false, osd: false, alttab: false },
    { cmd: 'quit' },
  ]);
  await Promise.resolve();
  assert.equal(done, false);
  host.emit('close');
  assert.equal(await stopped, true);
  assert.equal(host.listenerCount('close'), 0);
});

test('quit does not get stuck when the helper pipe stops responding', async () => {
  const host = new EventEmitter();
  host.stdin = { writable: true, end: () => { throw Error('pipe closed'); } };
  assert.equal(await stopHost(host, 5), false);
  assert.equal(host.listenerCount('close'), 0);
});

test('quit does not wait for a missing or already exited helper', async () => {
  assert.equal(await stopHost(null), true);
  assert.equal(await stopHost({ exitCode: 0 }), true);
});

test('LRC lines are read with their times, several stamps per line, sorted', () => {
  const lines = lyrics.parseLrc('[ar: x]\n[00:12.50]Первая\n[00:05.00][01:00.25]Припев\n[00:20]\n[00:30.1]<00:30.10>Слово <00:31.00>за словом');
  assert.deepEqual(
    lines.map((l) => [l.t, l.text]),
    [
      [5, 'Припев'],
      [12.5, 'Первая'],
      [20, ''],
      [30.1, 'Слово за словом'],
      [60.25, 'Припев'],
    ]
  );
});

test('titles lose the extras that break the lyrics search', () => {
  assert.equal(lyrics.clean('Song (feat. Someone) [Remastered 2011]'), 'Song');
  assert.equal(lyrics.clean('Песня - Radio Edit'), 'Песня');
  assert.equal(lyrics.clean('Track (Official Video)'), 'Track');
  assert.equal(lyrics.clean('Обычное название'), 'Обычное название');
  assert.equal(lyrics.firstArtist('Artist A, Artist B'), 'Artist A');
  assert.equal(lyrics.firstArtist('Artist A feat. B'), 'Artist A');
});

test('found lyrics stay cached, "not found" is asked again after a day', () => {
  const day = 24 * 3600 * 1000;
  const now = 10 * day;
  const words = { synced: true, lines: [] };
  assert.deepEqual(lyrics.fromCache(undefined, now), { hit: false });
  assert.deepEqual(lyrics.fromCache(words, now), { hit: true, res: words });
  assert.deepEqual(lyrics.fromCache({ miss: now - 1000 }, now), { hit: true, res: null });
  assert.equal(lyrics.fromCache({ miss: now - day - 1 }, now).hit, false);
  // saved by older versions: a bare null, no time
  assert.equal(lyrics.fromCache(null, now).hit, false);
});

test('Windows gets eight accent shades from the palette, the accent in the middle', () => {
  const c = colors.forPalette('violet');
  assert.equal(c.accent, '#7c4dff');
  assert.equal(c.palette.length, 8);
  assert.equal(c.palette[3], '#7c4dff');
  for (const h of c.palette) assert.match(h, /^#[0-9a-f]{6}$/);
  // lighter shades first, darker after
  const lum = (h) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
  assert.ok(lum(c.palette[0]) > lum(c.palette[2]) && lum(c.palette[2]) > lum(c.palette[3]) && lum(c.palette[3]) > lum(c.palette[6]));
  // the selection colour is darker than the accent (white text reads on it)
  assert.ok(lum(c.highlight) < lum(c.accent));
  assert.equal(colors.forPalette('nope').accent, '#7c4dff');
});


test('Aesthetic palettes are available without changing the Classic Violet palette', () => {
  assert.equal(colors.forPalette('violet').accent, '#7c4dff');
  for (const id of ['plum', 'rose', 'azure', 'emerald', 'amber']) {
    const palette = colors.forPalette(id);
    assert.match(palette.accent, /^#[0-9a-f]{6}$/);
    assert.equal(palette.palette.length, 8);
  }
});

test('custom desktop palette accepts three real RGB colours and no other payload', () => {
  assert.deepEqual(colors.customTriplet(['#AABBCC', '#123456', '#000000']), ['#aabbcc', '#123456', '#000000']);
  for (const invalid of [null, ['#123'], ['#123456', '#123456', 'red'], Array(3), ['#000000', '#ffffff', '#123456', '#ffffff']]) {
    assert.equal(colors.customTriplet(invalid), null);
  }
});

test('the color wheel maps directions and round-trips dark and vivid colors', () => {
  assert.deepEqual(wheelPoint(0, -1), { h: 0, s: 1 });
  assert.deepEqual(wheelPoint(1, 0), { h: 90, s: 1 });
  assert.deepEqual(wheelPoint(-2, 0), { h: 270, s: 1 });
  assert.equal(wheelPoint(0, 0).s, 0);
  assert.equal(hsvToHex(0, 1, 1), '#ff0000');
  assert.equal(hsvToHex(120, 1, 1), '#00ff00');
  for (const hex of ['#000000', '#ffffff', '#7650c9', '#29132f', '#4000f0']) {
    const { h, s, v } = hexToHsv(hex);
    assert.equal(hsvToHex(h, s, v), hex);
  }
  assert.equal(hexToHsv('#123'), null);
});

async function repeatClock(repeat) {
  const src = await readFile(new URL('../desktop/web/common.js', import.meta.url), 'utf8');
  const { mediaState } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let time = 0;
  let push;
  const media = mediaState(() => {}, { now: () => time, subscribe: (fn) => { push = fn; } });
  return (at, pos, patch = {}) => {
    time = at;
    push({ app: 'Telegram', title: 'Test', artist: 'Artist', status: 'playing', dur: 10000, pos, repeat, ...patch });
    return media.position();
  };
}

test('a same-track repeat restarts the lyric clock despite an unchanged timeline', async () => {
  const tick = await repeatClock('track');
  assert.equal(tick(0, 0), 0);
  assert.equal(tick(1000, 0), 1000);
  assert.equal(tick(9000, 0), 9000);
  assert.equal(tick(10000, 0), 0);
  assert.equal(tick(11200, 0), 1200);
  assert.equal(tick(21000, 0), 1000);
});

test('accept a real same-track rewind without detecting repeat mode', async () => {
  const tick = await repeatClock('none');
  assert.equal(tick(0, 8800), 8800);
  assert.equal(tick(900, 9700), 9700);
  assert.equal(tick(1300, 100), 100);
  assert.equal(tick(2300, 1100), 1100);
});

test('do not loop without a rewind or explicit single-track repeat', async () => {
  const tick = await repeatClock('none');
  assert.equal(tick(0, 0), 0);
  assert.equal(tick(9000, 0), 9000);
  assert.equal(tick(11000, 0), 10000);
});

test('reject the old end position after a repeat without ignoring its new timeline', async () => {
  const tick = await repeatClock('track');
  assert.equal(tick(0, 8250), 8250);
  assert.equal(tick(1000, 9250), 9250);
  assert.equal(tick(1900, 10000), 150);
  assert.equal(tick(2500, 10000), 750);
  assert.equal(tick(2700, 400), 400);
});

test('cold wallpaper waits for live position and joins the current lyric line', async () => {
  const src = await readFile(new URL('../desktop/web/common.js', import.meta.url), 'utf8');
  const { mediaState, lyricLineAt } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let time = 0;
  let send;
  const media = mediaState(() => {}, { now: () => time, subscribe: (fn) => { send = fn; } });
  const track = { app: 'Telegram', title: 'Test', artist: 'Artist', status: 'playing', dur: 210000 };
  const lines = [{ t: 0, text: 'Intro' }, { t: 60, text: 'Second verse' }, { t: 64, text: 'Chorus' }];
  send({ ...track, pos: 0, positionKnown: false });
  time = 650;
  send({ ...track, pos: 620, positionKnown: false });
  assert.equal(media.lyricPosition(), null);
  time = 900;
  send({ ...track, pos: 63200, positionKnown: true, snapshotAge: 1050 });
  assert.equal(media.lyricPosition(), 64250);
  assert.deepEqual(lyricLineAt(lines, media.lyricPosition() / 1000), { index: 2, text: 'Chorus' });
  time = 1400;
  send({ ...track, pos: 0, positionKnown: false });
  assert.equal(media.lyricPosition(), 64750);
  send({ ...track, title: 'Another song', pos: 0, positionKnown: false });
  assert.equal(media.lyricPosition(), null);
});
