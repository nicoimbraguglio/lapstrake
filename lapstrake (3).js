/* Lapstrake 0.1.0 - web pages made of parts people can change, keep, and still get updates to.

     <a-plank id="water">
       <p>Store one gallon per person per day.</p>
     </a-plank>
     <script src="lapstrake.js"></script>

   Readers can edit a part. Their version stays on their device, and the author's updates still arrive.
   A part borrowed from another page also says where it came from, and keeps the original it was copied from:

     <a-plank id="food" from="https://example.com/plan.html#food">
       ...your version...
       <template data-original>...the part exactly as you copied it...</template>
     </a-plank>

   With three versions (original, yours, theirs) we can tell WHO changed WHAT.
   With only two, all we could say is "these differ". The rules are in RULEBOOK.md.

   Works in a browser (window.Lapstrake) and in Node (require('./lapstrake.js')(window), with a jsdom window). */
(function () {
  'use strict';

  function make(window) {
    const { document, DOMParser, URL } = window;
    const LINKED = 'a-plank[from]';

    /* ---------- 1. Reading HTML ---------- */

    /* Tags that sit inside a line of text. */
    const INLINE = new Set(
      'STRONG EM B I A CODE BR IMG SPAN SMALL SUB SUP MARK U S Q CITE KBD VAR SAMP TIME ABBR DEL INS LABEL DFN BDI BDO WBR'.split(
        ' ',
      ),
    );
    /* The only tags allowed in from another site. */
    const TAGS = new Set(
      'P H1 H2 H3 H4 H5 H6 UL OL LI STRONG EM B I A CODE PRE BLOCKQUOTE TABLE CAPTION THEAD TBODY TR TH TD BR IMG SPAN FIGURE FIGCAPTION DL DT DD HR SMALL SUB SUP MARK U S Q CITE KBD VAR SAMP TIME ABBR DEL INS DFN'.split(
        ' ',
      ),
    );
    /* These are removed along with everything inside them. */
    const DROP = new Set(
      'SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE LINK META BASE FORM INPUT BUTTON TEXTAREA SELECT SVG MATH NOSCRIPT'.split(
        ' ',
      ),
    );

    /* Someone else's HTML is never trusted: keep known-safe tags and labels, drop everything else (rule 4.3). */
    function clean(html, site, keepLinks) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const notes = doc.createTreeWalker(doc.body, 128);
      const gone = [];
      while (notes.nextNode()) gone.push(notes.currentNode);
      gone.forEach(n => n.remove());
      (function walk(node) {
        for (const e of [...node.children]) {
          if (DROP.has(e.tagName.toUpperCase())) {
            e.remove();
            continue;
          }
          walk(e);
          if (!TAGS.has(e.tagName)) {
            e.replaceWith(...e.childNodes);
            continue;
          }
          for (const a of [...e.attributes]) {
            const link =
              (a.name === 'href' && e.tagName === 'A') || (a.name === 'src' && e.tagName === 'IMG');
            if (link) {
              try {
                const u = new URL(a.value, site || document.baseURI);
                if (!['http:', 'https:', 'mailto:'].includes(u.protocol)) throw 0;
                if (!keepLinks) e.setAttribute(a.name, u.href);
              } catch (x) {
                e.removeAttribute(a.name);
              }
            } else if (a.name === 'class') {
              const c = a.value
                .split(/\s+/)
                .filter(x => /^lang(uage)?-[\w-]+$/.test(x))
                .join(' ');
              c ? e.setAttribute('class', c) : e.removeAttribute('class');
            } // their styles mean nothing here
            else if (
              !['alt', 'title', 'colspan', 'rowspan', 'start', 'datetime'].includes(a.name)
            ) {
              e.removeAttribute(a.name);
            }
          }
        }
      })(doc.body);
      for (const a of doc.querySelectorAll('a')) {
        if (!a.textContent.trim() && !a.querySelector('img')) a.remove();
      } // leftover heading link icons
      return blocks(doc.body).join('\n');
    }

    /* Turn any run of spaces and line breaks into one space. */
    const squash = s => s.replace(/\s+/g, ' ').trim();
    /* Tidy spacing so that re-indenting a file never looks like an edit. Spacing inside <pre> is content. */
    const tidy = html =>
      html
        .split(/(<pre[\s>][\s\S]*?<\/pre>)/i)
        .map((x, i) => (i % 2 ? x : x.replace(/\s+/g, ' ')))
        .join('')
        .trim();

    /* A part is a list of blocks: a heading, a paragraph, a list... Loose text and inline tags form a paragraph.
       Each block also remembers its nodes, so the command can keep an author's source text as they wrote it. */
    function groups(el) {
      const out = [];
      let run = [];
      const flush = () => {
        while (
          run.length &&
          run[run.length - 1].nodeType === 3 &&
          !run[run.length - 1].data.trim()
        ) {
          run.pop();
        }
        if (run.length) {
          const p = document.createElement('p');
          run.forEach(n => p.append(n.cloneNode(true)));
          out.push({ html: tidy(p.outerHTML), nodes: run });
        }
        run = [];
      };
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          if (run.length || n.data.trim()) run.push(n);
        } else if (n.nodeType === 8) {
          flush();
          out.push({ html: '<!--' + n.data + '-->', nodes: [n] });
        } else if (n.nodeType !== 1 || n.matches('template[data-original]')) flush();
        else if (INLINE.has(n.tagName)) run.push(n);
        else {
          flush();
          out.push({ html: tidy(n.outerHTML).replace(/^(<pre[^>]*>)(?=\n)/, '$1\n'), nodes: [n] });
        }
      }
      flush();
      return out;
    }

    /* The blocks inside an element, as HTML text. */
    const blocks = el => groups(el).map(g => g.html);
    /* The same, starting from HTML text. */
    const split = html => {
      const t = document.createElement('template');
      t.innerHTML = html;
      return blocks(t.content);
    };
    /* Just the words, without any tags. */
    const words = html => {
      const t = document.createElement('template');
      t.innerHTML = html;
      return squash(t.content.textContent);
    };
    /* True if two pieces of HTML say the same thing, ignoring spacing. */
    const same = (a, b) => split(a).join('\n') === split(b).join('\n');

    /* ---------- 2. Merging (rulebook, section 3) ---------- */

    /* Compare two lists and find the longest set of items they share, in the same order.
       Returns a map from positions in the first list to positions in the second. */
    function common(first, second) {
      const matches = new Map();
      if (first.length * second.length > 4e6) return matches; // too big to compare quickly

      // best[i][j] is how many items can still be matched from here to the end of both lists.
      const best = Array.from(
        { length: first.length + 1 },
        () => new Uint32Array(second.length + 1),
      );
      for (let i = first.length - 1; i >= 0; i--) {
        for (let j = second.length - 1; j >= 0; j--) {
          best[i][j] =
            first[i] === second[j]
              ? best[i + 1][j + 1] + 1
              : Math.max(best[i + 1][j], best[i][j + 1]);
        }
      }

      // Walk from the start, always taking the path that keeps the most matches.
      let i = 0;
      let j = 0;
      while (i < first.length && j < second.length) {
        if (first[i] === second[j]) matches.set(i++, j++);
        else if (best[i + 1][j] >= best[i][j + 1]) i++;
        else j++;
      }
      return matches;
    }

    /* How alike two blocks are, from 0 (no words shared) to 1 (the same words). */
    function likeness(blockA, blockB) {
      const wordList = block =>
        words(block.replace(/></g, '> <')) // keep the words of neighboring list items apart
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) || [''];
      const wordsA = wordList(blockA);
      const wordsB = wordList(blockB);
      const total = wordsA.length + wordsB.length;
      let shared = 0;
      for (const word of wordsA) {
        const found = wordsB.indexOf(word);
        if (found < 0) continue;
        shared++;
        wordsB.splice(found, 1); // each word can only be matched once
      }
      return (2 * shared) / total;
    }

    /* Decide which blocks are "the same block", even if reworded (rule 3.7).
       Exact matches come first, then the closest rewordings that use the same tag. */
    function pair(before, after) {
      const pairs = common(before, after);
      const taken = new Set(pairs.values());
      const tagOf = block => (block.match(/^<(\w+)/) || [])[1];

      const candidates = [];
      before.forEach((oldBlock, i) => {
        if (pairs.has(i)) return;
        after.forEach((newBlock, j) => {
          if (taken.has(j) || tagOf(oldBlock) !== tagOf(newBlock)) return;
          candidates.push({ score: likeness(oldBlock, newBlock), i, j });
        });
      });

      candidates.sort((a, b) => b.score - a.score);
      for (const { score, i, j } of candidates) {
        if (score < 0.5 || pairs.has(i) || taken.has(j)) continue;
        pairs.set(i, j);
        taken.add(j);
      }

      // A list can change a lot and still be the same list. If each side has just one left, match them.
      for (const tag of ['ul', 'ol']) {
        const oldLists = before
          .map((_, i) => i)
          .filter(i => !pairs.has(i) && tagOf(before[i]) === tag);
        const newLists = after
          .map((_, j) => j)
          .filter(j => !taken.has(j) && tagOf(after[j]) === tag);
        if (oldLists.length !== 1 || newLists.length !== 1) continue;
        pairs.set(oldLists[0], newLists[0]);
        taken.add(newLists[0]);
      }
      return pairs;
    }

    /* Combine two edits of the same block, word by word.
       Returns null if both sides touched the same words, so a person can decide. */
    function weave(original, mine, theirs) {
      if (/^<(pre|!--)/.test(original)) return null; // code and notes: never guess

      const pieces = block => block.match(/<[^>]+>|[^\s<]+|\s+/g) || []; // tags, words, spaces
      const o = pieces(original);
      const m = pieces(mine);
      const t = pieces(theirs);
      const inMine = common(o, m);
      const inTheirs = common(o, t);
      const equal = (x, y) => x.join('') === y.join('');

      // Words that survived in all three versions are fixed points.
      // Between two fixed points, at most one side may have made a change.
      const result = [];
      let oStart = 0;
      let mStart = 0;
      let tStart = 0;
      for (let k = 0; k <= o.length; k++) {
        const atEnd = k === o.length;
        if (!atEnd && !(inMine.has(k) && inTheirs.has(k))) continue;

        const oGap = o.slice(oStart, k);
        const mGap = m.slice(mStart, atEnd ? m.length : inMine.get(k));
        const tGap = t.slice(tStart, atEnd ? t.length : inTheirs.get(k));
        if (equal(mGap, oGap)) result.push(...tGap);
        else if (equal(tGap, oGap) || equal(mGap, tGap)) result.push(...mGap);
        else return null;

        if (atEnd) break;
        result.push(o[k]);
        oStart = k + 1;
        mStart = inMine.get(k) + 1;
        tStart = inTheirs.get(k) + 1;
      }

      // If joining the pieces broke the HTML, don't use it.
      const html = result.join('');
      const test = document.createElement('template');
      test.innerHTML = html;
      return tidy(test.innerHTML) === tidy(html) ? html : null;
    }

    /* Merge a list item by item, so two people can both add to it (rule 3.8).
       Returns null if any item needs a person to decide. */
    function mergeList(original, mine, theirs) {
      const parts = [original, mine, theirs].map(list =>
        list.match(/^(<(ul|ol)\b[^>]*>)([\s\S]*)<\/\2>$/),
      );
      if (parts.some(part => !part || part[2] !== parts[0][2])) return null;
      const [was, my, their] = parts;
      const plan = merge(was[3], my[3], their[3]);
      if (plan.asks.length) return null;
      const openingTag = my[1] === was[1] ? their[1] : my[1];
      return openingTag + settle(plan, []).join('') + '</' + was[2] + '>';
    }

    /* Decide one block that exists in all three versions. This is the heart of the rulebook. */
    function decide(original, mine, theirs) {
      if (mine === theirs) return { kind: 'same', html: theirs };
      if (mine === original) {
        return { kind: 'theirs', html: theirs, was: original, note: 'Changed by the author' };
      }
      if (theirs === original) return { kind: 'mine', html: mine };

      const both = mergeList(original, mine, theirs) ?? weave(original, mine, theirs);
      if (both) {
        const note = 'You both changed this, in different places';
        return { kind: 'both', html: both, was: mine, note };
      }
      return { kind: 'ask', why: 'You both changed the same words.', mine, theirs };
    }

    /* Merge a whole part. Every block in the result says where it came from:
         same    nobody disagrees          theirs  the author's change
         mine    the reader's change       both    two changes combined
         ask     a person has to choose
       With "review" on, a removal is a question too. Authors use that to check suggestions. */
    function merge(originalHtml, mineHtml, theirsHtml, review) {
      const original = split(originalHtml);
      const mine = split(mineHtml);
      const theirs = split(theirsHtml);

      // Where each original block ended up on each side, and the same maps backwards.
      const toMine = pair(original, mine);
      const toTheirs = pair(original, theirs);
      const fromMine = new Map([...toMine].map(([o, m]) => [m, o]));
      const fromTheirs = new Map([...toTheirs].map(([o, t]) => [t, o]));

      const result = [];
      const placed = new Map(); // position in mine -> its block in the result

      // First, go through the author's version in order.
      theirs.forEach((theirBlock, t) => {
        const o = fromTheirs.get(t);

        if (o === undefined) {
          // New from the author. If the reader added the very same thing, keep just one.
          const twin = mine.findIndex((block, m) => !fromMine.has(m) && block === theirBlock);
          if (twin >= 0) {
            const block = { kind: 'same', html: theirBlock };
            placed.set(twin, block);
            result.push(block);
          } else {
            result.push({ kind: 'theirs', html: theirBlock, note: 'Added by the author' });
          }
          return;
        }

        const m = toMine.get(o);
        if (m === undefined) {
          // The reader removed this. It stays gone, unless the author has changed it since.
          if (theirBlock === original[o]) return;
          const why = 'You removed this, and the author has since changed it.';
          result.push({ kind: 'ask', why, mine: '', theirs: theirBlock });
          return;
        }

        const block = decide(original[o], mine[m], theirBlock);
        placed.set(m, block);
        result.push(block);
      });

      // Then, add what only the reader has.
      mine.forEach((myBlock, m) => {
        if (placed.has(m)) return;
        const o = fromMine.get(m);
        const isNew = o === undefined;
        const untouched = !isNew && myBlock === original[o];
        if (untouched && !review) return; // the author removed it, and the reader never changed it

        let block = { kind: 'mine', html: myBlock };
        if (!isNew) {
          const why = untouched
            ? 'They removed this.'
            : 'The author removed this, but you had changed it.';
          block = { kind: 'ask', why, mine: myBlock, theirs: '' };
        }

        // It goes right after the block it followed in the reader's version.
        let position = 0;
        for (let before = m - 1; before >= 0; before--) {
          if (!placed.has(before)) continue;
          position = result.indexOf(placed.get(before)) + 1;
          break;
        }
        result.splice(position, 0, block);
        placed.set(m, block);
      });

      // If only the reader rearranged things, their order wins (rule 3.1).
      if (inOrder(toTheirs) && !inOrder(toMine)) useMyOrder(result, placed);

      const removed = original.filter(
        (block, o) => !toTheirs.has(o) && toMine.has(o) && mine[toMine.get(o)] === block,
      );
      return { blocks: result, removed, asks: result.filter(block => block.kind === 'ask') };
    }

    /* True if the blocks still come in the order they had originally. */
    function inOrder(positions) {
      const list = [...positions].sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
      return list.every((position, i) => i === 0 || position > list[i - 1]);
    }

    /* Put the result in the reader's order. Blocks only the author has follow the one before them. */
    function useMyOrder(result, placed) {
      const positionOf = new Map([...placed].map(([m, block]) => [block, m]));
      const runs = [{ position: -1, blocks: [] }];
      for (const block of result) {
        if (positionOf.has(block)) runs.push({ position: positionOf.get(block), blocks: [] });
        runs[runs.length - 1].blocks.push(block);
      }
      runs.sort((a, b) => a.position - b.position);
      result.splice(0, result.length, ...runs.flatMap(run => run.blocks));
    }

    /* ---------- 3. Borrowed parts (rulebook, section 4) ---------- */

    /* Make text safe to put inside an HTML label. */
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

    /* Find the part an address points at. An id on a heading means that heading and everything under it (rule 4.2). */
    function pick(doc, id) {
      const el = id && doc.getElementById(id);
      if (!el) return null;
      const H = 'h1,h2,h3,h4,h5,h6';
      let h = el.closest(H);
      if (!h && !el.textContent.trim() && !el.querySelector('img')) {
        // an empty marker beside or before a heading
        const near = el.parentElement.querySelectorAll(H);
        const next =
          el.nextElementSibling ||
          (el.parentElement.textContent.trim() ? null : el.parentElement.nextElementSibling);
        h = near.length === 1 ? near[0] : next && next.matches(H) ? next : null;
      }
      if (!h) return el.innerHTML;
      const level = +h.tagName[1];
      const size = h.textContent.trim().length;
      const first = h.outerHTML;
      const find = n =>
        n.nodeType !== 1
          ? 99
          : Math.min(
              99,
              ...[n, ...n.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(x =>
                /^H[1-6]$/.test(x.tagName) ? +x.tagName[1] : 99,
              ),
            );
      const bare = n => {
        while ((n = n.nextElementSibling)) {
          if (n.textContent.trim() && !/^(A|SPAN|BUTTON)$/.test(n.tagName)) return false;
        }
        return true;
      };
      while (
        bare(h) &&
        h.parentElement &&
        h.parentElement !== doc.body &&
        h.parentElement.querySelectorAll('h1,h2,h3,h4,h5,h6').length === 1 &&
        h.parentElement.textContent.trim().length < size + 20
      ) {
        h = h.parentElement;
      } // some sites wrap headings in a box
      let out = first;
      for (let n = h.nextSibling; n && find(n) > level; n = n.nextSibling) {
        out += n.nodeType === 1 ? n.outerHTML : n.nodeType === 3 ? esc(n.data) : '';
      }
      return out;
    }

    /* Write a borrowed part: the copy, plus the original it was copied from (rule 4.1). */
    function wrap(from, base, id) {
      return (
        '<a-plank id="' +
        esc(id) +
        '" from="' +
        esc(from) +
        '">\n' +
        base +
        '\n<template data-original>' +
        base +
        '</template>\n</a-plank>'
      );
    }

    /* Compare a borrowed part with its source. Changes nothing. */
    async function check(section, loader) {
      const from = section.getAttribute('from');
      const t = section.querySelector(':scope > template[data-original]');
      if (!t) return { state: 'nobase' };
      const got = await loader(from);
      if (got.state !== 'ok') return { state: got.state };
      const theirs = got.clean ?? clean(got.html, new URL(from, document.baseURI).href);
      const base = blocks(t.content).join('\n');
      const mine = blocks(section).join('\n');
      const edited = !same(base, mine);
      const quote = section.hasAttribute('quote');
      if (split(base).length && !split(theirs).length) return { state: 'empty', edited, quote }; // far more likely a broken page than an author deleting everything
      return same(theirs, base)
        ? { state: 'current', edited, quote }
        : { state: 'update', edited, quote, theirs, plan: merge(base, mine, theirs) };
    }

    /* Settle a plan. picks: for each "ask", either 'mine', 'theirs' or 'both'. */
    function settle(plan, picks) {
      let n = 0;
      return plan.blocks.flatMap(r => {
        if (r.kind !== 'ask') return [r.html];
        const p = picks[n++];
        if (!['mine', 'theirs', 'both'].includes(p)) throw Error('Every question needs an answer.');
        return (p === 'both' ? [r.mine, r.theirs] : [r[p]]).filter(Boolean);
      });
    }
    /* ---------- 4. A reader's own version (rulebook, section 2) ---------- */

    /* Makes one part editable. The page's own HTML is the original. A reader's version lives only in their
       browser, beside the original it was made from, so a later visit can tell who changed what. */
    function stick(section, options) {
      const opt = options || {};
      const inner = el => blocks(el).join('\n');
      const key = 'lapstrake:' + document.location.pathname + '#' + section.id;
      let original = opt.original ?? inner(section);
      let kept = null;
      let prev = null;
      let view = 'mine';
      let editing = false;
      let note = '';
      let failed = false;
      /* Read and save the reader's version in this browser. */
      const load = () => {
        try {
          const v = JSON.parse(window.localStorage.getItem(key));
          kept = v && typeof v.base === 'string' && typeof v.mine === 'string' ? v : null;
        } catch (e) {
          /* storage is off: keep what is in memory */
        }
      };
      const store = () => {
        try {
          kept
            ? window.localStorage.setItem(key, JSON.stringify({ base: kept.base, mine: kept.mine }))
            : window.localStorage.removeItem(key);
          failed = false;
        } catch (e) {
          failed = true;
        }
      };
      /* Small helpers for building the buttons and messages under a part. */
      const make = (tag, props, ...kids) => {
        const e = Object.assign(document.createElement(tag), props);
        e.append(...kids);
        return e;
      };
      const button = (text, act) => {
        const b = make('button', { type: 'button', textContent: text, onclick: act });
        b.style.cssText =
          'font:inherit;color:inherit;background:none;border:1px solid;border-radius:4px;padding:8px 12px;min-height:44px;margin:0 8px 8px 0;cursor:pointer';
        return b;
      };
      const bar = make('div', {});
      bar.setAttribute('data-lapstrake-bar', '');
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Your copy of this part');
      bar.style.cssText = 'margin:16px 0;padding-top:12px;border-top:1px solid;font-size:16px';
      section.after(bar);
      const say = make('p', {});
      say.setAttribute('role', 'status');
      say.style.margin = '0 0 8px';
      const tools = make('div', {});
      bar.append(say, tools);
      /* Put a version on the page, if it isn't there already. */
      const show = html => {
        if (inner(section) !== html) section.innerHTML = html;
      };

      /* Bring in the author's latest. Anything that needs the reader waits; their version stays up meanwhile. */
      function update() {
        if (!kept || editing) return null;
        if (same(kept.base, kept.mine)) {
          kept = null;
          store();
          return null;
        }
        if (same(kept.base, original) || !split(original).length) return null;
        const plan = merge(kept.base, kept.mine, original);
        if (plan.asks.length) return plan;
        finish(plan, []);
        return null;
      }

      /* Save a finished merge. The author's version becomes the new original (rule 3.3). */
      function finish(plan, picks) {
        prev = kept;
        const got =
          plan.blocks.filter(b => b.kind === 'theirs' || b.kind === 'both').length +
          plan.removed.length +
          picks.filter(p => p !== 'mine').length;
        kept = { base: original, mine: settle(plan, picks).join('\n') };
        store();
        note = got
          ? 'The author updated this part. Their changes are in, and yours are still here.'
          : 'The author updated this part. Your version stays as it was.';
      }

      /* Only one tab may edit at a time, or the last one to save would erase the other's changes.
         Starting to edit leaves a note that makes any other tab stop. */
      const claim = () => {
        try {
          window.localStorage.setItem(key + ':editing', String(Date.now() + Math.random()));
          window.localStorage.removeItem(key + ':editing');
        } catch (e) {
          /* storage is off, so tabs can't affect each other */
        }
      };
      /* What a screen reader hears while a part is being edited. */
      const EDITING = {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Your copy of this part',
      };

      /* Start and stop editing. The first edit is what makes the reader's own copy. */
      function edit() {
        if (!failed) load(); // another tab may have saved something newer
        claim();
        if (!kept) kept = { base: original, mine: original };
        view = 'mine';
        prev = null;
        note = '';
        editing = true;
        show(kept.mine);
        section.contentEditable = 'true';
        for (const [name, value] of Object.entries(EDITING)) section.setAttribute(name, value);
        try {
          document.execCommand('defaultParagraphSeparator', false, 'p');
        } catch (e) {
          /* older browsers */
        }
        draw();
        section.focus();
      }

      function stopEditing() {
        section.removeAttribute('contenteditable');
        for (const name of Object.keys(EDITING)) section.removeAttribute(name);
      }
      function done() {
        editing = false;
        stopEditing();
        if (kept) {
          kept.mine = inner(section);
          store();
        }
        draw();
      }

      /* Save a file the reader can send. It's written like a borrowed part, so the same rules merge it (rule 5.1). */
      function suggest() {
        const at = document.location.href.split('#')[0] + '#' + encodeURIComponent(section.id);
        const text =
          '<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Suggested changes</title>\n<a-plank from="' +
          esc(at) +
          '">\n' +
          kept.mine +
          '\n<template data-original>' +
          kept.base +
          '</template>\n</a-plank>\n';
        if (opt.onsuggest) return opt.onsuggest(text);
        const a = make('a', {
          href: window.URL.createObjectURL(new window.Blob([text], { type: 'text/html' })),
          download: 'suggestion.html',
        });
        a.click();
        setTimeout(() => window.URL.revokeObjectURL(a.href), 10000);
        const to = section.getAttribute('suggest-to');
        note =
          'Saved suggestion.html. ' + (to ? 'Send it to ' + to + '.' : 'Send it to the author.');
        draw();
      }

      /* Update what's on the page: the right version, the message and the buttons. */
      function draw() {
        const plan = update();
        const mine = !!kept;
        tools.replaceChildren();
        if (editing) {
          say.textContent = failed
            ? 'This browser won’t let the page save your changes. They’ll be lost when you leave.'
            : 'You’re editing your own copy. It saves as you type, only on this device.';
          tools.append(button('Done', done));
          return;
        }
        show(mine && view === 'mine' ? kept.mine : original);
        if (failed && mine) {
          note =
            'This browser won’t let the page save your changes. They’ll be lost when you leave.';
        }
        if (!mine) {
          say.textContent = note;
          tools.append(button('Edit my copy', edit));
          if (prev) tools.append(button('Undo', undo));
          return;
        }
        if (plan && view === 'mine') {
          say.textContent =
            'The author changed something you changed too. Your version stays until you choose.';
          const picks = [];
          const go = button('Update my copy', () => {
            finish(plan, picks);
            draw();
          });
          go.disabled = true;
          go.style.opacity = 0.5;
          plan.asks.forEach((q, n) => {
            const set = make('fieldset', {}, make('legend', { textContent: q.why }));
            set.style.cssText =
              'margin:0 0 12px;border:1px solid;border-radius:4px;padding:8px 12px';
            for (const [v, label] of [
              ['mine', 'Keep mine'],
              ['theirs', 'Use the author’s'],
              ['both', 'Keep both'],
            ]) {
              if (v === 'both' && (!q.mine || !q.theirs)) continue;
              const i = make('input', { type: 'radio', name: key + n, value: v });
              i.onchange = () => {
                picks[n] = v;
                if (plan.asks.every((_, k) => picks[k])) {
                  go.disabled = false;
                  go.style.opacity = 1;
                }
              };
              const l = make(
                'label',
                {},
                i,
                ' ' + label + (v === 'both' ? '' : ': ' + (words(q[v]) || '(removed)')),
              );
              l.style.cssText = 'display:block;padding:8px 0';
              set.append(l);
            }
            tools.append(set);
          });
          tools.append(go);
        } else {
          say.textContent =
            view === 'original' ? 'This is the author’s version.' : note || 'This is your version.';
        }
        if (view === 'mine') tools.append(button('Edit', edit));
        if (prev && view === 'mine') tools.append(button('Undo', undo));
        tools.append(
          button(view === 'mine' ? 'See the original' : 'Back to mine', () => {
            view = view === 'mine' ? 'original' : 'mine';
            draw();
          }),
          button('Suggest to author', suggest),
          button('Start clean', () => {
            prev = kept;
            kept = null;
            view = 'mine';
            note = 'Back to the author’s version.';
            store();
            draw();
          }),
        );
      }

      function undo() {
        const p = prev;
        prev = null;
        kept = p;
        note = '';
        store();
        if (same(p.base, original)) return draw();
        /* undoing an update: hold it back until the next visit */ const now = original;
        original = p.base;
        draw();
        note = 'Put back. The author’s changes will be offered again next time.';
        say.textContent = note;
        original = now;
      }

      section.addEventListener('input', () => {
        if (editing) {
          kept.mine = inner(section);
          const was = failed;
          store();
          if (failed !== was) draw();
        }
      });
      section.addEventListener('paste', e => {
        if (!editing) return;
        e.preventDefault();
        document.execCommand(
          'insertText',
          false,
          (e.clipboardData || window.clipboardData).getData('text/plain'),
        );
      });
      window.addEventListener('storage', e => {
        if (e.key === key + ':editing' && e.newValue && editing) {
          note = 'You started editing in another tab, so this one stopped. Your changes are saved.';
          editing = false;
          stopEditing();
          load();
          draw();
          return;
        }
        if (e.key === key && !editing) {
          load();
          draw();
        }
      });
      load();
      draw();
      return {
        refresh(html) {
          original = split(html).join('\n');
          prev = null;
          note = '';
          draw();
        },
        get original() {
          return original;
        },
        get mine() {
          return kept && kept.mine;
        },
      };
    }
    /* ---------- 5. The tag (rulebook, section 1) ---------- */

    /* Teach the browser what <a-plank> means. */
    function define(script) {
      if (!window.customElements || window.customElements.get('a-plank')) return;
      const style = document.createElement('style');
      style.textContent = ':where(a-plank){display:block}';
      document.head.prepend(style);
      const ready = f =>
        document.readyState === 'loading'
          ? document.addEventListener('DOMContentLoaded', f, { once: true })
          : f();
      window.customElements.define(
        'a-plank',
        class extends window.HTMLElement {
          connectedCallback() {
            ready(() => {
              if (
                this.lapstrake ||
                !this.isConnected ||
                this.hasAttribute('locked') ||
                this.parentElement.closest('a-plank')
              ) {
                return;
              }
              if (this.closest('p')) {
                return console.warn(
                  'Lapstrake: a paragraph before this <a-plank> was never closed. Add </p> before it.',
                  this,
                );
              }
              if (!this.id) {
                return console.warn(
                  'Lapstrake: this <a-plank> needs an id, so readers can\u2019t edit it.',
                  this,
                );
              }
              this.lapstrake = stick(this);
            });
          }
        },
      );
      /* Offline is a second small file, because browsers only allow it from the site itself. */
      const file = script && script.getAttribute('data-offline');
      const sw = window.navigator.serviceWorker;
      if (!sw || !window.isSecureContext) return;
      window.addEventListener('load', async () => {
        try {
          if (!file) {
            for (const g of await sw.getRegistrations()) {
              if (
                /\/lapstrake-offline\.js$/.test(
                  (g.active || g.installing || g.waiting || {}).scriptURL || '',
                )
              ) {
                g.unregister();
              }
            }
            return;
          }
          await sw.register(file);
          const on = (await sw.ready).active;
          const here = document.location.origin;
          const urls = [
            document.location.href.split('#')[0],
            ...window.performance.getEntriesByType('resource').map(e => e.name),
          ].filter(u => u.startsWith(here + '/'));
          on.postMessage({ lapstrake: 'keep', urls: [...new Set(urls)] });
        } catch (e) {
          console.warn('Lapstrake: offline use could not start.', e);
        }
      });
    }

    return {
      check,
      settle,
      merge,
      clean,
      pick,
      wrap,
      groups,
      words,
      stick,
      define,
      LINKED,
      version: '0.1.0',
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = make;
  else {
    window.Lapstrake = make(window);
    window.Lapstrake.define(document.currentScript);
  }
})();
