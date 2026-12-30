#!/usr/bin/env node
'use strict';
/* lapstrake: keep borrowed parts of HTML connected to where they came from.
   Uses the same merge rules as lapstrake.js, but on the files of a website. */
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { JSDOM } = require('jsdom');
const S = require('./lapstrake.js')(new JSDOM('', { url: 'http://local.invalid/' }).window);

const HELP = `Keep borrowed parts connected to where they came from.

  lapstrake copy <address#id>      Print a borrowed part, ready to paste into your page
  lapstrake check [files]          Show what changed at the source. Saves nothing
  lapstrake update [files]         Merge the changes into your files
  lapstrake accept <suggestion> <page>
                               Review a reader's suggested changes to your page

Files can be pages or folders. With none, it looks through this folder.

Options for update:
  --mine | --theirs | --both   Answer every question the same way
  --no-backup                  (also for accept) Don't save the old version as page.html.bak

check finishes with code 0 if all is current, 1 if there are updates, 2 if something needs attention.`;

const LOCAL = 'http://local.invalid/';
const root = fs.realpathSync(process.cwd());
const LIMIT = 10e6;
/* Text from other sites goes to your terminal, so strip anything that could control it. */
const plain = s =>
  String(s)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .trim();
/* A block as one short line of plain text. */
const short = html => {
  const t = plain(html.startsWith('<!--') ? html : S.words(html)) || plain(html);
  return t.length > 160 ? t.slice(0, 157) + '...' : t;
};
const say = s => console.log(s);
const rel = f => path.relative(root, f) || f;
const web = u => /^https?:/i.test(u);
const slash = p => p.split(path.sep).join('/');
/* Something the person can fix. Shown as a plain sentence, without technical details. */
class Problem extends Error {}

/* ---------- Finding the original ---------- */

/* Get a page from the web. Each page is only fetched once per run. */
const seen = new Map();

function fetchPage(url) {
  if (!seen.has(url)) {
    seen.set(
      url,
      (async () => {
        let r;
        try {
          r = await fetch(url, {
            signal: AbortSignal.timeout(20000),
            headers: { accept: 'text/html', 'user-agent': 'lapstrake/0.1' },
          });
        } catch (e) {
          throw new Problem('Could not reach the original. Your copy is untouched.');
        }
        if (r.status === 404 || r.status === 410) {
          throw new Problem('The original page is gone. Your copy is untouched.');
        }
        if (!r.ok) {
          throw new Problem(
            'The original site answered with error ' + r.status + '. Your copy is untouched.',
          );
        }
        const type = r.headers.get('content-type') || 'text/html';
        if (!/html/i.test(type)) {
          throw new Problem('The address is not a web page (' + plain(type) + ').');
        }
        const parts = [];
        let size = 0;
        for await (const c of r.body) {
          size += c.length;
          if (size > LIMIT) throw new Problem('The original page is too large to read.');
          parts.push(c);
        }
        return {
          doc: new JSDOM(Buffer.concat(parts), { url: r.url, contentType: type }).window.document,
          url: r.url,
        };
      })(),
    );
  }
  return seen.get(url);
}

/* An original can be on the web, or another file in the same project. */
async function original(from, page) {
  let doc;
  let site;
  let id;
  const cut = from.indexOf('#');
  if (cut < 0) {
    throw new Problem('The address needs a # and the id of a part, like guide.html#water.');
  }
  try {
    id = decodeURIComponent(from.slice(cut + 1));
  } catch (e) {
    throw new Problem('The address is not valid.');
  }
  if (web(from)) {
    const got = await fetchPage(from.slice(0, cut));
    doc = got.doc;
    site = got.url + (got.url.includes('#') ? '' : '#' + id);
  } else {
    if (/^[a-z][a-z0-9+.-]+:/i.test(from) || from.startsWith('//')) {
      throw new Problem('Only http and https addresses, or files in this folder, can be used.');
    }
    let p;
    try {
      p = decodeURIComponent(from.slice(0, cut));
    } catch (e) {
      throw new Problem('The address is not valid.');
    }
    let file = p.startsWith('/')
      ? path.join(root, p)
      : p
        ? path.resolve(path.dirname(page), p)
        : page;
    try {
      file = fs.realpathSync(file);
    } catch (e) {
      throw new Problem('The original file is gone: ' + plain(p) + '. Your copy is untouched.');
    }
    if (path.relative(root, file).startsWith('..') || path.isAbsolute(path.relative(root, file))) {
      throw new Problem('The original is outside this folder, so it was not read.');
    }
    doc = new JSDOM(read(file).text).window.document;
    site = LOCAL + slash(path.relative(root, file)).split('/').map(encodeURIComponent).join('/');
  }
  const html = S.pick(doc, id);
  if (html === null) {
    throw new Problem(
      'A page answered, but it no longer has a part called "' +
        plain(id) +
        '". Your copy is untouched. That page is titled "' +
        short(doc.title || 'untitled') +
        '". Some sites show automated tools a robot check instead of the real page.',
    );
  }
  /* Links to files in this project stay relative to your page. */
  const dir = slash(path.relative(root, path.dirname(page)));
  const clean = S.clean(html, site).replace(
    / (href|src)="http:\/\/local\.invalid\/([^"#?]*)/g,
    (_, a, p) => ' ' + a + '="' + (path.posix.relative(dir, p) || '.'),
  );
  const lic = doc.querySelector('a[rel~="license"],link[rel~="license"]');
  return { state: 'ok', clean, license: lic && lic.href };
}

/* ---------- Your files ---------- */

/* Read a page, making sure it can be written back exactly. */
function read(file) {
  const raw = fs.readFileSync(file);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch (e) {
    throw new Problem('This file is not saved as UTF-8 text, so it was skipped.');
  }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  return { text: text.slice(bom.length), bom, raw };
}

/* Find the web pages in the files and folders given. */
function find(args) {
  const out = new Set();
  const isPage = f => /\.html?$/i.test(f);
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile() && isPage(f)) out.add(fs.realpathSync(f));
    }
  };
  for (const a of args.length ? args : ['.']) {
    let st;
    try {
      st = fs.statSync(a);
    } catch (e) {
      throw new Problem('No such file or folder: ' + a);
    }
    st.isDirectory() ? walk(path.resolve(a)) : out.add(fs.realpathSync(a));
  }
  return [...out].sort();
}

/* Rewrite one part, keeping your own source text for every block that did not change. */
function rewrite(text, dom, section, plan, picks, theirs, keyOf) {
  const loc = dom.nodeLocation(section);
  if (!loc || !loc.startTag || !loc.endTag) {
    throw new Problem('This part has no closing tag, so it was not changed.');
  }
  const from = loc.startTag.endOffset;
  const to = loc.endTag.startOffset;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const own = new Map();
  let first = null;
  for (const g of S.groups(section)) {
    const a = dom.nodeLocation(g.nodes[0]);
    const z = dom.nodeLocation(g.nodes[g.nodes.length - 1]);
    if (!a || !z) continue;
    let start = a.startOffset;
    let end = z.endOffset;
    while (/\s/.test(text[start]) && start < end) start++;
    while (/\s/.test(text[end - 1]) && end > start) end--;
    const lead = text.slice(from, start).match(/\s*$/)[0];
    if (first === null) first = lead;
    const k = keyOf ? keyOf(g) : g.html;
    if (!own.has(k)) own.set(k, []);
    own.get(k).push(lead + text.slice(start, end));
  }
  const indent = ((first || '').match(/\n([ \t]*)$/) || [])[1] || '';
  const gap = eol + indent;
  const body = S.settle(plan, picks)
    .map(h => {
      const mine = own.get(h);
      return mine && mine.length ? mine.shift() : gap + h.replace(/\n/g, eol);
    })
    .join('');
  const tail = (text.slice(0, to).match(/\n([ \t]*)$/) || [])[1] || '';
  if (keyOf) return { from, to, html: body + eol + tail };
  return {
    from,
    to,
    html:
      body +
      gap +
      '<template data-original>' +
      theirs.replace(/\n/g, eol) +
      '</template>' +
      eol +
      tail,
  };
}

/* Save a page. The old version is kept, and a file that changed in the meantime is never overwritten. */
function save(file, was, text, backup) {
  if (!fs.readFileSync(file).equals(was.raw)) {
    throw new Problem(
      'The file changed while you were answering, so nothing was saved. Run it again.',
    );
  }
  if (backup) fs.copyFileSync(file, file + '.bak');
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(tmp, was.bom + text, { mode: fs.statSync(file).mode, flag: 'wx' });
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/* ---------- Commands ---------- */

/* Print what changed in one part. */
function report(r) {
  for (const b of r.plan.blocks) {
    if (b.kind === 'theirs') {
      say('    ' + b.note + ':');
      if (b.was) say('      - ' + short(b.was));
      say('      + ' + short(b.html));
    }
    if (b.kind === 'both') say('    ' + b.note + '. Combined:\n      = ' + short(b.html));
    if (b.kind === 'ask') {
      say(
        '    Needs you. ' +
          b.why +
          '\n      yours:  ' +
          (b.mine ? short(b.mine) : '(removed)') +
          '\n      theirs: ' +
          (b.theirs ? short(b.theirs) : '(removed)'),
      );
    }
  }
  for (const h of r.plan.removed) say('    Removed by the author:\n      - ' + short(h));
  const kept = r.plan.blocks.filter(b => b.kind === 'mine').length;
  if (kept) {
    say(
      '    ' +
        kept +
        (kept === 1 ? ' change of yours stays as it is.' : ' changes of yours stay as they are.'),
    );
  }
}

/* Go through the questions in one part. Returns null if the person skips it. */
async function ask(plan, rl, all) {
  const picks = [];
  for (const q of plan.asks) {
    const both = q.mine && q.theirs;
    if (all) {
      picks.push(all === 'both' && !both ? 'mine' : all);
      continue;
    }
    if (!rl) return null;
    say(
      '\n    ' +
        q.why +
        '\n      yours:  ' +
        (q.mine ? short(q.mine) : '(removed)') +
        '\n      theirs: ' +
        (q.theirs ? short(q.theirs) : '(removed)'),
    );
    for (;;) {
      const a = (
        await rl.question(
          '    Keep [m]ine, use [t]heirs' +
            (both ? ', keep [b]oth' : '') +
            ', or [s]kip this part? ',
        )
      )
        .trim()
        .toLowerCase()[0];
      if (a === 's') return null;
      const p = { m: 'mine', t: 'theirs', b: both && 'both' }[a];
      if (p) {
        picks.push(p);
        break;
      }
    }
  }
  return picks;
}

/* The check and update commands. */
async function run(files, opt) {
  let pieces = 0;
  let updates = 0;
  let saved = 0;
  let waiting = 0;
  let trouble = 0;
  for (const file of files) {
    let was;
    let dom;
    try {
      was = read(file);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      say(rel(file) + '\n  ' + e.message);
      trouble++;
      continue;
    }
    if (!/<a-plank[^>]*\sfrom\s*=/i.test(was.text)) continue;
    dom = new JSDOM(was.text, { includeNodeLocations: true });
    const edits = [];
    for (const section of dom.window.document.querySelectorAll(S.LINKED)) {
      if (!section.querySelector(':scope > template[data-original]')) {
        pieces++;
        trouble++;
        say(
          rel(file) +
            '\n  ' +
            plain(section.getAttribute('from')) +
            (section.closest('p')
              ? "\n    There's a paragraph before this part that was never closed. Add </p> before it."
              : "\n    This part has lost its stored original, so it can't be merged."),
        );
        continue;
      }
      pieces++;
      const from = section.getAttribute('from');
      say(rel(file) + '\n  ' + plain(from));
      try {
        if (section.parentElement.closest('a-plank')) {
          throw new Problem(
            "This part is inside another plank. That isn't supported yet, so it was skipped.",
          );
        }
        const got = await original(from, file);
        const r = await S.check(section, async () => got);
        if (r.quote && r.edited) {
          say(
            "    Marked as a quote, but the words differ from what you copied. Remove the quote label if that's intended.",
          );
        }
        if (r.state === 'empty') {
          throw new Problem(
            'The original part is empty now, which may be a mistake on their side. Your copy is untouched.',
          );
        }
        if (r.state === 'current') {
          say('    Up to date.');
          continue;
        }
        updates++;
        if (!opt.write) {
          report(r);
          continue;
        }
        report({ plan: { ...r.plan, blocks: r.plan.blocks.filter(b => b.kind !== 'ask') } });
        const picks = await ask(r.plan, opt.rl, opt.all);
        if (!picks) {
          waiting++;
          say(
            '    Not updated: ' +
              (opt.rl
                ? 'you skipped it.'
                : 'it has a question only you can answer. Run this in a terminal, or add --mine, --theirs or --both.'),
          );
          continue;
        }
        edits.push(rewrite(was.text, dom, section, r.plan, picks, r.theirs));
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        trouble++;
        say('    ' + e.message);
      }
    }
    if (edits.length) {
      try {
        let text = was.text;
        for (const e of edits.sort((a, b) => b.from - a.from)) {
          text = text.slice(0, e.from) + e.html + text.slice(e.to);
        }
        save(file, was, text, opt.backup);
        saved += edits.length;
        say(
          '  Saved ' +
            rel(file) +
            (opt.backup ? ' (old version: ' + path.basename(file) + '.bak)' : ''),
        );
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        trouble++;
        say('  ' + e.message);
      }
    }
  }
  if (!pieces && !trouble) say('No borrowed parts found.');
  else {
    say(
      '\n' +
        [
          pieces + (pieces === 1 ? ' part' : ' parts'),
          opt.write ? saved + ' updated' : updates + ' with updates',
          waiting && waiting + ' waiting for you',
          trouble && trouble + ' with problems',
        ]
          .filter(Boolean)
          .join(', ') +
        '.',
    );
  }
  return trouble ? 2 : (opt.write ? waiting : updates) ? 1 : 0;
}

/* The accept command. A reader's suggestion comes from a stranger, so it is cleaned, and every change is yours to approve. */
async function accept(from, file, opt) {
  const sdoc = new JSDOM(read(from).text).window.document;
  const pieces = [...sdoc.querySelectorAll(S.LINKED)].filter(s =>
    s.querySelector(':scope > template[data-original]'),
  );
  if (!pieces.length) throw new Problem('That file has no suggested changes in it.');
  const was = read(file);
  const dom = new JSDOM(was.text, { includeNodeLocations: true });
  const doc = dom.window.document;
  const edits = [];
  let took = 0;
  let lossy = false;
  for (const p of pieces) {
    let id;
    try {
      id = decodeURIComponent(p.getAttribute('from').split('#')[1] || '');
    } catch (e) {
      id = '';
    }
    const target = id && doc.getElementById(id);
    if (!target) throw new Problem('Your page has no part called "' + plain(id) + '".');
    const tidy = h => S.clean(h, LOCAL, true);
    const keys = new Map();
    const parts = S.groups(target).map((g, i) => {
      const h = tidy(g.html);
      const one = S.groups(new JSDOM(h).window.document.body).length === 1;
      const k = one && !g.html.startsWith('<!--') ? h : '<!--keep' + i + '-->';
      keys.set(g.html, k);
      return { g, k };
    });
    const theirs = tidy(p.innerHTML);
    const base = tidy(p.querySelector(':scope > template[data-original]').innerHTML);
    const plan = S.merge(base, parts.map(x => x.k).join('\n'), theirs, true);
    /* Every change becomes a question. */
    plan.blocks = plan.blocks.map(b =>
      b.kind === 'theirs' || b.kind === 'both'
        ? {
            kind: 'ask',
            mine: b.was || '',
            theirs: b.html,
            why: b.was
              ? b.kind === 'both'
                ? 'They changed this, and so have you since. This combines both:'
                : 'They changed this:'
              : 'They added this:',
          }
        : b,
    );
    plan.asks = plan.blocks.filter(b => b.kind === 'ask');
    const picks = [];
    for (const a of plan.asks) {
      say(
        '\n  ' +
          a.why
            .replace(
              'The author removed this, but you had changed it.',
              'They removed this, but you have changed it since.',
            )
            .replace(
              'You removed this, and the author has since changed it.',
              'They changed something you have since removed.',
            )
            .replace('You both changed the same words.', 'You have both changed these words.') +
          (a.mine ? '\n    - ' + short(a.mine) : '') +
          (a.theirs ? '\n    + ' + short(a.theirs) : '\n    + (removed)'),
      );
      let yes = opt.all;
      if (!yes) {
        if (!opt.rl) {
          throw new Problem(
            'Run this in a terminal to choose, or add --all to accept everything. Nothing was saved.',
          );
        }
        for (;;) {
          const r = (await opt.rl.question('  Accept? [y]es or [n]o: ')).trim().toLowerCase()[0];
          if (r === 'y' || r === 'n') {
            yes = r === 'y';
            break;
          }
        }
      }
      if (yes) {
        took++;
        const old = a.mine && parts.find(x => x.k === a.mine);
        if (old && a.theirs) {
          // keep your own opening tag, with its ids and classes
          const tag = h => h.match(/^<[^>]*>/)[0];
          const mineTag = tag(old.g.html);
          if (mineTag.split(/[\s>]/)[0] === tag(a.theirs).split(/[\s>]/)[0]) {
            a.theirs = mineTag + a.theirs.slice(tag(a.theirs).length);
          }
          if (old.g.html.slice(mineTag.length) !== old.k.slice(tag(old.k).length)) lossy = true;
        }
      }
      picks.push(yes ? 'theirs' : 'mine');
    }
    if (picks.includes('theirs')) {
      edits.push(rewrite(was.text, dom, target, plan, picks, '', g => keys.get(g.html)));
    }
  }
  if (!edits.length) {
    say('\nNothing changed.');
    return 0;
  }
  edits.sort((a, b) => b.from - a.from);
  for (let i = 1; i < edits.length; i++) {
    if (edits[i].to > edits[i - 1].from) {
      throw new Problem('The suggestions overlap, so nothing was saved.');
    }
  }
  let text = was.text;
  for (const e of edits) text = text.slice(0, e.from) + e.html + text.slice(e.to);
  save(file, was, text, opt.backup);
  say(
    '\nSaved ' +
      rel(file) +
      ' with ' +
      took +
      (took === 1 ? ' change.' : ' changes.') +
      (lossy
        ? '\nSome special formatting inside a changed paragraph was simplified. Compare it with ' +
          path.basename(file) +
          '.bak.'
        : ''),
  );
  return 0;
}

/* Read what was typed, and run the right command. */
async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = rest.filter(a => a.startsWith('--'));
  const args = rest.filter(a => !a.startsWith('--'));
  if (!cmd || ['help', '--help', '-h'].includes(cmd) || flags.includes('--help')) {
    say(HELP);
    return 0;
  }
  const okay =
    { update: ['--mine', '--theirs', '--both', '--no-backup'], accept: ['--all', '--no-backup'] }[
      cmd
    ] || [];
  const bad = flags.filter(f => !okay.includes(f));
  if (bad.length) throw new Problem('Unknown option: ' + bad[0]);
  if (cmd === 'copy') {
    if (args.length !== 1) {
      throw new Problem(
        'Give one address, like: lapstrake copy https://example.com/guide.html#water',
      );
    }
    let got;
    try {
      got = await original(args[0], path.join(root, 'page.html'));
    } catch (e) {
      if (e instanceof Problem) {
        e.message = e.message
          .replace(' Your copy is untouched.', '')
          .replace('it no longer has a part', 'it has no part')
          .replace('is gone', 'was not found');
      }
      throw e;
    }
    if (!got.clean) throw new Problem('That part has no text or images to copy.');
    say(S.wrap(args[0], got.clean, decodeURIComponent(args[0].split('#')[1]) || 'copy'));
    console.error(
      got.license
        ? '\nLicense given by that page: ' + plain(got.license)
        : "\nThat page doesn't label its license. Check that you're allowed to reuse it.",
    );
    return 0;
  }
  if (cmd === 'check') return run(find(args), {});
  if (cmd === 'update') {
    const all = flags.filter(f => f !== '--no-backup').map(f => f.slice(2));
    if (all.length > 1) throw new Problem('Pick one of --mine, --theirs or --both.');
    const rl =
      !all.length && process.stdin.isTTY
        ? readline.createInterface({ input: process.stdin, output: process.stdout })
        : null;
    try {
      return await run(find(args), {
        write: true,
        all: all[0],
        rl,
        backup: !flags.includes('--no-backup'),
      });
    } finally {
      if (rl) rl.close();
    }
  }
  if (cmd === 'accept') {
    if (args.length !== 2) {
      throw new Problem(
        'Give the suggestion and your page, like: lapstrake accept suggestion.html guide.html',
      );
    }
    for (const a of args) if (!fs.existsSync(a)) throw new Problem('No such file: ' + a);
    const all = flags.includes('--all');
    const rl =
      !all && process.stdin.isTTY
        ? readline.createInterface({ input: process.stdin, output: process.stdout })
        : null;
    try {
      return await accept(args[0], fs.realpathSync(args[1]), {
        all,
        rl,
        backup: !flags.includes('--no-backup'),
      });
    } finally {
      if (rl) rl.close();
    }
  }
  throw new Problem('Unknown command: ' + cmd + '\n\n' + HELP);
}

main().then(
  c => {
    process.exitCode = c;
  },
  e => {
    console.error(e instanceof Problem ? e.message : e);
    process.exitCode = 2;
  },
);
