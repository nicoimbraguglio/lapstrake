'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { spawn } = require('child_process'),
  { JSDOM } = require('jsdom');
const S = require('../lapstrake.js')(new JSDOM('', { url: 'http://my.example/' }).window),
  CLI = path.join(__dirname, '../cli.js');
const P = (...x) => x.map(t => '<p>' + t + '</p>').join(''),
  html = r => r.blocks.map(b => b.html),
  kinds = r => r.blocks.map(b => b.kind);

/* ---- merge rules ---- */
test('different words in one paragraph combine', () =>
  assert.deepEqual(
    html(
      S.merge(
        P('one gallon for three days'),
        P('two gallon for three days'),
        P('one gallon for three weeks'),
      ),
    ),
    ['<p>two gallon for three weeks</p>'],
  ));
test('the same words ask', () =>
  assert.deepEqual(
    kinds(
      S.merge(
        P('one gallon for three days'),
        P('one gallon for five days'),
        P('one gallon for ten days'),
      ),
    ),
    ['ask'],
  ));
test('additions from both sides stay', () =>
  assert.deepEqual(html(S.merge(P('a b c'), P('a b c', 'mine'), P('theirs', 'a b c'))), [
    '<p>theirs</p>',
    '<p>a b c</p>',
    '<p>mine</p>',
  ]));
test('what I deleted stays deleted', () =>
  assert.equal(S.merge(P('a b c', 'x y z'), P('a b c'), P('a b c', 'x y z')).blocks.length, 1));
test('deleted, then changed by the author, asks', () =>
  assert.deepEqual(kinds(S.merge(P('a b c', 'x y z'), P('a b c'), P('a b c', 'x y z w'))), [
    'same',
    'ask',
  ]));
test('author removed what I edited: asks', () =>
  assert.deepEqual(kinds(S.merge(P('a b c', 'x y z'), P('a b c', 'x y z w'), P('a b c'))), [
    'same',
    'ask',
  ]));
test('author reorders, my edit follows', () =>
  assert.deepEqual(
    html(
      S.merge(
        P('one two three', 'four five six'),
        P('one two three!', 'four five six'),
        P('four five six', 'one two three'),
      ),
    ),
    ['<p>four five six</p>', '<p>one two three!</p>'],
  ));
test('loose text with inline tags is one paragraph', () =>
  assert.equal(
    S.clean('Store <b>one</b> gallon <a href="/x">each</a>', 'http://a.example/p'),
    '<p>Store <b>one</b> gallon <a href="http://a.example/x">each</a></p>',
  ));
test('empty heading links are dropped', () =>
  assert.equal(S.clean('<h2>Hi<a href="#hi"></a></h2>'), '<h2>Hi</h2>'));
test('punctuation does not hide a match', () =>
  assert.deepEqual(kinds(S.merge(P('Keep cool.'), P('Keep cool.'), P('Keep cool and dark.'))), [
    'theirs',
  ]));
test('my own order stays when only I rearranged', () => {
  const B = P('one two', 'three four', 'five six');
  assert.deepEqual(
    html(
      S.merge(
        B,
        P('five six', 'one two', 'three four'),
        P('one two', 'new here', 'three four', 'five six'),
      ),
    ),
    ['<p>five six</p>', '<p>one two</p>', '<p>new here</p>', '<p>three four</p>'],
  );
});
test('spacing in code is kept, and is stable', () => {
  for (const c of ['<pre>a\n    b\n\n  c</pre>', '<pre>\n\na\n b</pre>']) {
    const once = S.clean(c);
    assert.equal(S.clean(once), once);
    assert.match(once, /\n +b/);
  }
});
test('an id on a heading takes everything under it', () => {
  const d = new JSDOM(
    '<h2 id="a">A</h2><p>1</p><h3>Sub</h3><p>2</p><h2>B</h2><p>3</p><div class="w"><h2 id="c">C</h2><span>[edit]</span></div><p>4</p><div><h2>D</h2></div><p>5</p>',
  ).window.document;
  assert.equal(S.pick(d, 'a'), '<h2 id="a">A</h2><p>1</p><h3>Sub</h3><p>2</p>');
  assert.match(S.pick(d, 'c'), /C<\/h2>/);
  assert.equal(S.pick(d, 'none'), null);
});
test('an id on an empty marker finds its heading', () => {
  const d = new JSDOM(
      '<div><h2>A</h2><a id="a"></a></div><p>1</p><h2>B</h2><p>2</p><a id="c"></a><h2>C</h2><p>3</p><p><a id="e"></a></p><h2>E</h2><p>4</p><section id="none"></section>',
    ).window.document,
    w = i => S.words(S.pick(d, i));
  assert.equal(w('a'), 'A1');
  assert.equal(w('c'), 'C3');
  assert.equal(w('e'), 'E4');
  assert.equal(w('none'), '');
});
test('harmful source code is stripped', () => {
  const out = S.clean(
    '<p onclick="x()" style="position:fixed" class="modal">hi<script>1</script><img src=x onerror=y()><a href=" javascript:z()">l</a></p><iframe src=q></iframe><svg><a href=x>s</a></svg><style>p{}</style><!--n--><math><mi><img src=x onerror=1></mi></math><a href="data:text/html,x">d</a><form action=x><input></form>',
    'http://e.example/',
  );
  assert.doesNotMatch(
    out,
    /onclick|script|onerror|iframe|svg|style|modal|<!--|data:|form|input|math/,
  );
  assert.match(out, /hi/);
});
test('random merges never lose a word from either side', () => {
  let s = 7;
  const R = n => (s = (s * 48271) % 2147483647) % n,
    W = 'ab cd ef gh ij kl mn op qr st'.split(' ');
  for (let t = 0; t < 1500; t++) {
    const base = [0, 1, 2, 3].map(
        i => '<p>' + [0, 1, 2, 3, 4, 5, 6, 7].map(j => W[R(10)] + i + j).join(' ') + '</p>',
      ),
      mine = base.slice(),
      th = base.slice(),
      i = R(4),
      j = R(4);
    mine[i] = mine[i].replace(/\S+7<\/p>/, 'MINE</p>');
    th[j] = th[j].replace(/<p>\S+/, '<p>THEIRS');
    if (R(3) === 0) mine.splice(R(5), 0, '<p>ADDED</p>');
    const r = S.merge(base.join(''), mine.join(''), th.join('')),
      o = html(r).join('');
    assert.equal(r.asks.length, 0);
    assert.ok(
      o.includes('MINE') &&
        o.includes('THEIRS') &&
        o.includes('ADDED') === mine.join('').includes('ADDED'),
    );
  }
});

/* ---- the command, on real files and a real web server ---- */
const pages = {};
let port, dir;
const server = http.createServer((q, r) => {
  const p = pages[q.url];
  if (p && p.redirect) {
    r.writeHead(302, { location: p.redirect });
    return r.end();
  }
  r.writeHead(p ? p.status || 200 : 404, {
    'content-type': (p && p.type) || 'text/html; charset=utf-8',
  });
  r.end(p ? (p.body ?? p) : 'x');
});
test.before(async () => {
  await new Promise(k => server.listen(0, '127.0.0.1', k));
  port = server.address().port;
});
test.after(() => server.close());
test.beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lapstrake-')));
  for (const k in pages) delete pages[k];
});
const run = (...a) =>
  new Promise(k => {
    const c = spawn(process.execPath, [CLI, ...a], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '',
      err = '';
    c.stdout.on('data', d => (out += d));
    c.stderr.on('data', d => (err += d));
    c.on('close', code => k({ code, out, err }));
  });
const put = (f, t) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  },
  get = f => fs.readFileSync(path.join(dir, f), 'utf8');
const url = p => 'http://127.0.0.1:' + port + p;
const G = (days, extra = '') =>
  `<!doctype html><title>Guide</title><h1>Guide</h1><section id="water"><h2>Water</h2><p>Store one gallon each for ${days}.</p><p>Keep it cool.</p>${extra}</section>`;
const before =
    '<!DOCTYPE html>\n<html>\n<head><title>Mine</title><!-- keep  me -->\n<STYLE>p { color : red }</STYLE></head>\n<body   class=x>\n<P>Odd   spacing & unquoted</P>\n',
  after = '\n<p>Below\n<script>if (a<b && c) { go("</p>") }</script>\n</body>\n</html>\n\n';

test('copy, edit, update: both sets of changes, rest of file byte for byte', async () => {
  pages['/g.html'] = G('three days');
  const c = await run('copy', url('/g.html#water'));
  assert.equal(c.code, 0, c.err);
  assert.match(c.err, /license/);
  put(
    'site/page.html',
    before +
      c.out
        .replace('Keep it cool.', 'Keep it cool, in the   closet.')
        .replace(
          '<template',
          '<!-- my note -->\n<div class="box"><p>Ours is by the paint.</p></div>\n<template',
        ) +
      after,
  );
  assert.equal((await run('check')).code, 0);
  const untouched = get('site/page.html');
  pages['/g.html'] = G('two weeks', '<ul><li>Extra for pets</li></ul>');
  const k = await run('check', 'site');
  assert.equal(k.code, 1);
  assert.match(
    k.out,
    /- Store one gallon each for three days\.\s+\+ Store one gallon each for two weeks/,
  );
  assert.equal(get('site/page.html'), untouched);
  const u = await run('update');
  assert.equal(u.code, 0, u.out + u.err);
  const now = get('site/page.html');
  assert.ok(now.startsWith(before) && now.endsWith(after.trimStart()), now);
  for (const w of [
    'two weeks',
    'in the   closet',
    '<div class="box"><p>Ours is by the paint.</p></div>',
    '<!-- my note -->',
    'Extra for pets',
  ])
    assert.ok(now.includes(w), w);
  assert.equal(get('site/page.html.bak'), untouched);
  assert.equal((await run('check')).code, 0);
  assert.equal((await run('update')).code, 0);
  assert.equal(get('site/page.html'), now);
});
test('a question is never guessed at', async () => {
  pages['/g.html'] = G('three days');
  const c = await run('copy', url('/g.html#water'));
  const page = c.out.replace('three days', 'five days');
  put('p.html', page);
  pages['/g.html'] = G('ten days');
  const u = await run('update');
  assert.equal(u.code, 1);
  assert.equal(get('p.html'), page);
  assert.ok(!fs.existsSync(path.join(dir, 'p.html.bak')));
  assert.equal((await run('update', '--mine', '--no-backup')).code, 0);
  assert.ok(get('p.html').includes('five days'));
  assert.ok(!fs.existsSync(path.join(dir, 'p.html.bak')));
  assert.equal((await run('check')).code, 0);
});
test('broken originals never touch your copy', async () => {
  pages['/g.html'] = G('three days');
  const c = await run('copy', url('/g.html#water'));
  put('p.html', c.out);
  for (const [bad, msg] of [
    [undefined, /gone/],
    [{ status: 500, body: 'x' }, /error 500/],
    ['<p>moved</p>', /no longer has/],
    ['<section id="water"></section>', /empty now/],
    [{ type: 'application/pdf', body: 'x' }, /not a web page/],
  ]) {
    if (bad) pages['/g.html'] = bad;
    else delete pages['/g.html'];
    const u = await run('update', '--theirs');
    assert.equal(u.code, 2);
    assert.match(u.out, msg);
    assert.equal(get('p.html'), c.out);
  }
});
test('several pieces in one file, Windows line endings, byte order mark', async () => {
  pages['/g.html'] = G('three days') + '<h2 id="food">Food</h2><p>Buy rice.</p>';
  const a = await run('copy', url('/g.html#water')),
    b = await run('copy', url('/g.html#food'));
  put(
    'p.html',
    '\uFEFF' +
      ('<h1>é</h1>\n' + a.out + '<hr>\n' + b.out + '<footer>x</footer>\n').replace(/\n/g, '\r\n'),
  );
  pages['/g.html'] = G('two weeks') + '<h2 id="food">Food</h2><p>Buy rice and beans.</p>';
  assert.equal((await run('update')).code, 0);
  const now = get('p.html');
  assert.ok(
    now.startsWith('\uFEFF<h1>é</h1>\r\n') &&
      now.endsWith('<footer>x</footer>\r\n') &&
      now.includes('two weeks') &&
      now.includes('beans'),
  );
  assert.ok(!/[^\r]\n/.test(now));
  assert.equal((await run('check')).code, 0);
});
test('originals in the same project: links stay relative, nothing outside is read', async () => {
  put('parts/a.html', '<div id="x"><p>See <a href="more.html">more</a> v1</p></div>');
  put(
    'sub/p.html',
    '<a-plank from="../parts/a.html#x">\n  <p>old</p>\n  <template data-original><p>old</p></template>\n</a-plank>\n<a-plank from="../../../../../../etc/hostname#x"><p>a</p><template data-original><p>a</p></template></a-plank>',
  );
  const u = await run('update');
  assert.match(u.out, /outside this folder|gone/);
  assert.match(get('sub/p.html'), /\n  <p>See <a href="..\/parts\/more.html">more<\/a> v1<\/p>\n/);
});
test('a quote that was reworded is pointed out', async () => {
  pages['/g.html'] = G('three days');
  const c = await run('copy', url('/g.html#water'));
  put('p.html', c.out.replace(' from=', ' quote from=').replace('Keep it cool', 'Keep it hot'));
  assert.match((await run('check')).out, /Marked as a quote/);
});
test('hostile original: no code saved, no terminal control codes', async () => {
  pages['/g.html'] = G('three days');
  const c = await run('copy', url('/g.html#water'));
  put('p.html', c.out);
  pages['/g.html'] = G(
    'two weeks',
    '<p>\u001b[2Jx</p><script>bad()</script></template></section><img src=x onerror=bad()>',
  );
  const u = await run('update');
  assert.ok(!u.out.includes('\u001b'));
  assert.doesNotMatch(get('p.html'), /bad\(\)|onerror/);
});
test('unusual files: not UTF-8, unclosed, nested, redirect, wrong use', async () => {
  fs.writeFileSync(path.join(dir, 'latin.html'), Buffer.from([0x3c, 0x70, 0x3e, 0xe9]));
  assert.match((await run('check')).out, /UTF-8/);
  fs.rmSync(path.join(dir, 'latin.html'));
  pages['/g.html'] = G('three days');
  pages['/old.html'] = { redirect: '/g.html' };
  const c = await run('copy', url('/old.html#water'));
  put('p.html', c.out);
  assert.equal((await run('check')).code, 0);
  const open = c.out.replace(/<\/a-plank>\s*$/, '');
  put('p.html', open);
  pages['/g.html'] = G('two weeks');
  assert.match((await run('update')).out, /no closing tag/);
  assert.equal(get('p.html'), open);
  assert.equal((await run('nonsense')).code, 2);
  assert.equal((await run('update', '--mien')).code, 2);
  assert.equal((await run('check', 'nope')).code, 2);
  assert.equal((await run('copy', url('/g.html'))).code, 2);
});

test('a reader suggestion merges into the author page, cleaned, with everything else untouched', async () => {
  const page =
    '<h1>Site</h1>\n<a-plank id="g">\n  <h2 class="big" id="top">Water</h2>\n  <!-- draft -->\n  <p class="lead">Store one gallon a day.</p>\n  <div class="grid"><p>A</p><p>B</p></div>\n  <p>See <a href="more.html" class="btn">more</a>.</p>\n  <p>Written after they copied.</p>\n</a-plank>\n<footer  >x</footer>\n';
  put('g.html', page);
  const base =
    '<h2 class="big" id="top">Water</h2>\n<p class="lead">Store one gallon a day.</p>\n<div class="grid"><p>A</p><p>B</p></div>\n<p>See <a href="more.html" class="btn">more</a>.</p>';
  put(
    's.html',
    '<a-plank from="https://x.example/g.html#g">' +
      base.replace('one gallon', 'at least one gallon') +
      '<p onclick="bad()">Rotate it yearly.<script>bad()</script></p><template data-original>' +
      base +
      '</template></a-plank>',
  );
  const no = await run('accept', 's.html', 'g.html');
  assert.equal(no.code, 2);
  assert.equal(get('g.html'), page);
  const r = await run('accept', 's.html', 'g.html', '--all');
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(
    get('g.html'),
    page
      .replace('one gallon', 'at least one gallon')
      .replace('they copied.</p>\n', 'they copied.</p>\n  <p>Rotate it yearly.</p>\n'),
  );
});

test('an unclosed paragraph before a part is explained', async () => {
  put(
    'p.html',
    '<p>oops\n<a-plank id="a" from="x.html#a"><p>a</p><template data-original><p>a</p></template></a-plank>',
  );
  assert.match((await run('check')).out, /never closed/);
});
/* ---- the shared rulebook cases ---- */
for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, '../rules/cases.json'), 'utf8'))
  .cases)
  test('rule: ' + c.name, () => {
    const r = S.merge(c.original.join(''), c.yours.join(''), c.theirs.join(''));
    assert.deepEqual(
      r.blocks.map(b => (b.kind === 'ask' ? { ask: { yours: b.mine, theirs: b.theirs } } : b.html)),
      c.result,
    );
  });
