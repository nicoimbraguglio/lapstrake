# Lapstrake

**Build web pages out of parts people can change, keep, and still get updates to.**

*In a lapstrake boat, each plank overlaps the next and they're fastened together. On a Lapstrake page, your version overlaps the original, and the two stay connected.*

![A shared packing list with a reader's own changes, and a question about one line both people changed](https://raw.githubusercontent.com/nicoimbraguglio/lapstrake/main/demo/screenshot.png)

On a normal page you can read, or you can copy and paste and lose touch with the original. Lapstrake adds one tag that gives you both:

```html
<a-plank id="water">
  <p>Store one gallon per person per day, for three days.</p>
</a-plank>
<script src="lapstrake.js"></script>
```

1. **A reader changes a part.** It's their own copy, on their device. Everyone else still sees yours.
2. **You publish an update.** It's merged into their copy, and their changes stay.
3. **You both changed the same words?** It asks them.
4. **They improved something?** They can send it to you, and you accept or refuse each change.

There's no account, server or browser extension. Without the script, it's still a normal page.

**Status: early draft.** Read [what it can't do yet](#what-it-cant-do-yet) before relying on it.

## Try it

**[Open the demo](https://nicoimbraguglio.github.io/lapstrake/demo/)**. Nothing to install.

## Build a page with it

The quickest way is one line, with nothing to download:

```html
<script src="https://cdn.jsdelivr.net/npm/lapstrake@0.1.0/lapstrake.js"></script>
```

If you want it to work offline too, or don't want to depend on another site, copy the `starter` folder instead. It has a small page and the two files it needs. Edit `index.html`, then put the folder on any web host.

`lapstrake-offline.js` lets readers open the page without a connection after their first visit. It has to be on a real website (`https`), and it doesn't run when you open the file from your computer. If you don't want it, remove `data-offline` from the script tag.

Two things to remember:

- Never change a part's `id`. It's how a reader's version is found again.
- Close the paragraph before a part with `</p>`.

Good fits are pages people adapt: recipes, checklists, lesson plans, how-to guides, emergency plans.

## The rulebook

[RULEBOOK.md](RULEBOOK.md) says exactly how a part must behave. This project is one tool that follows it. You're welcome to write another, in any language. `rules/cases.json` has examples to test yours against.

## The command

This is for authors. It takes in suggestions, and borrows parts from other pages. You need [Node.js](https://nodejs.org) 22.22.2 or newer. Install it with `npm install -g lapstrake`.

```
lapstrake accept suggestion.html guide.html            # go through a reader's changes
lapstrake copy https://example.com/plan.html#food      # get a part to paste into your page
lapstrake check                                        # see what changed at the source
lapstrake update                                       # merge it, asking when it needs you
```

Commands that change a file keep the old version as `page.html.bak`. Don't upload those.

Being able to borrow something doesn't mean you're allowed to. `lapstrake copy` shows the source's license when the page has one.

## What it can't do yet

- A reader's version lives in one browser. Clearing site data deletes it, and Safari can delete it after seven days without a visit.
- Anyone using the same browser can see the changes.
- It's for words, not apps. Buttons and other scripted things inside a part can stop working once a reader changes it.
- Combined paragraphs can read oddly, so they're worth a look.
- Images from other sites don't load offline.
- Borrowed parts update when the author runs the command, not by themselves. Some sites show automated tools a robot check instead of the page.
- It hasn't been tested on real phones or with screen readers.

Found something broken? Please [open an issue](https://github.com/nicoimbraguglio/lapstrake/issues).

## Reading the code

Start with `decide` in `lapstrake.js`. It's about ten lines, and it's the rulebook's main table as code. The comments point to the rule each part follows.

| File | What it does |
|---|---|
| `lapstrake.js` | The tag, editing, saving and merging |
| `lapstrake-offline.js` | Opening pages without a connection |
| `cli.js` | The author's command |
| `rules/cases.json` | Worked examples of the merge rules |

Run the tests with `npm install`, then `npm test`.

## Earlier work

The pieces here aren't new. I haven't found them put together this way for ordinary web pages. If you know of something that does, please tell me.

- [IsaWiki](https://www.researchgate.net/publication/221267309_From_the_writable_web_to_global_editability): personal versions of other people's pages, from the mid-2000s
- [Federated Wiki](https://en.wikipedia.org/wiki/Federated_Wiki): copying pages between sites
- [Offshoot](https://github.com/wighawag/offshoot): projects started from a template that can still take its improvements
- [Git](https://git-scm.com): merging two sets of changes using the version they both started from
- [Page Editor](https://github.com/rkeshri04/page-editor) and other extensions: saving your own changes to any page
- [W3C PROV](https://www.w3.org/TR/prov-overview/): words for how one thing came from another
- [Project Xanadu](https://en.wikipedia.org/wiki/Project_Xanadu): copies that stay connected to their source

## Credits and license

Designed and built by Nico Imbraguglio, using Claude (Anthropic's AI model) to write the code.

Free to use, change and share under the [Apache 2.0 license](LICENSE).
