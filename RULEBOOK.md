# The Lapstrake rulebook

Version 1.0, draft. Written by Nico Imbraguglio.

Lapstrake is a way to build web pages out of parts that people can change, keep, and still get updates to. This rulebook says how those parts must behave. Anyone may make a tool that follows it, in any programming language, and those tools should all work with each other's pages.

"Must" means a tool that doesn't do it isn't following the rulebook. "Should" means there needs to be a good reason not to.

## The promises

Everything else here exists to keep these five promises. If a rule and a promise ever disagree, the promise wins and the rule needs fixing.

1. **Your changes are yours.** They are never overwritten, and never sent anywhere unless you choose to.
2. **The original stays the original.** One person's changes never alter what others see.
3. **Updates still arrive.** Changing a part doesn't cut you off from its author.
4. **Nobody guesses for you.** When both sides changed the same thing, a person decides.
5. **The page always works.** Without Lapstrake, it is still a normal page anyone can read.

## Words used here

- **Part:** a section of a page inside an `<a-plank>` tag. Think of each part as a plank in a boat's hull.
- **Author:** whoever publishes the page. **Reader:** whoever is looking at it.
- **Original:** the author's version at the moment a copy was made.
- **Yours:** the copy, with any changes. **Theirs:** the author's version now.
- **Block:** one top-level piece of a part, such as a heading, a paragraph or a whole list.

## 1. The tag

```html
<a-plank id="water">
  <h2>Water</h2>
  <p>Store one gallon per person per day.</p>
</a-plank>
```

- **1.1** A part is an `<a-plank>` element holding ordinary HTML. That HTML must be in the page itself, so it can be read without any script.
- **1.2** A part readers can change must have an `id` that is unique on the page. Authors should never change it, because it's how a reader's version is found again.
- **1.3** The paragraph before a part must be closed with `</p>`. Browsers put an unknown tag inside an unclosed paragraph, which breaks the part.
- **1.4** Parts must not be placed inside other parts. A tool that finds one must leave the inner part alone.

| Label | Meaning |
|---|---|
| `id` | The part's name. |
| `from` | The address this part was copied from, ending in `#` and the part's id there. |
| `quote` | This part should match its source word for word. |
| `locked` | Readers can't edit this part. |
| `suggest-to` | Where readers should send suggestions, such as an email address. |

Tools must ignore labels they don't know, and must not remove them.

## 2. When a reader changes a part

- **2.1** The first change makes the reader's own copy. The tool must keep two things: the reader's version, and the original it was made from.
- **2.2** The copy must stay on the reader's device unless they choose to send it.
- **2.3** Changes must be saved as they're made. If they can't be saved, the reader must be told right away.
- **2.4** The reader must always be able to see the author's version, and to go back to it.
- **2.5** Editing the same part in two places at once, such as two tabs, must never erase either change.

## 3. When the author changes a part

The tool compares three versions: the original, yours and theirs. First it matches up the blocks, then it decides each one.

| Yours | Theirs | Result |
|---|---|---|
| Unchanged | Unchanged | Keep it |
| Unchanged | Changed | Use theirs |
| Changed | Unchanged | Keep yours |
| Changed | Changed the same way | Use it once |
| Changed | Changed in different words | Combine them, and say so |
| Changed | Changed in the same words | **Ask** |
| Removed | Unchanged | Leave it out |
| Removed | Changed | **Ask** |
| Unchanged | Removed | Leave it out |
| Changed | Removed | **Ask** |
| Added | | Keep it, after the block it followed |
| | Added | Add it, in the author's place |

- **3.1** If only one side rearranged the blocks, use that side's order. If both did, use the author's.
- **3.2** Until every question is answered, your version must stay exactly as it was.
- **3.3** After an update, their version becomes the new original.
- **3.4** The person must be told that an update came in, and should be able to undo it.
- **3.5** If the author's version is missing, unreachable or empty, nothing may change.
- **3.6** Differences in spacing between words aren't changes, except inside `<pre>`.
- **3.7** Two reworded blocks should count as the same block when they use the same tag and share at least half their words.
- **3.8** Lists are merged item by item, using these same rules, so two people can both add to one. If each side has only one unmatched list of the same kind, they count as the same list.

`rules/cases.json` has worked examples of these rules. A tool follows section 3 only if it gets every one of them right.

## 4. Borrowing a part from another page

```html
<a-plank id="food" from="https://example.com/plan.html#food">
  <p>Your version, changed however you like.</p>
  <template data-original><p>The part exactly as it was copied.</p></template>
</a-plank>
```

- **4.1** A borrowed part must say where it came from with `from`, and must keep its original in a `<template data-original>` directly inside it. Everything needed to update it is then in the page itself.
- **4.2** If the id belongs to a heading, the part is that heading and everything under it, up to the next heading of the same or higher level.
- **4.3** Content from another site must be cleaned before use. Scripts, styles, forms, frames, event handlers and links that run code must be removed.
- **4.4** Links and images in a borrowed part must keep pointing where they did on the source page.
- **4.5** `from` is a claim, not proof. Tools must not present it as proof of who wrote something.
- **4.6** Being able to borrow something doesn't mean you're allowed to. Tools should show the source page's license when it has one.

For tools that use the W3C PROV vocabulary, `from` means `prov:wasDerivedFrom`, and with `quote` it means `prov:wasQuotedFrom`.

## 5. Sending a change back

- **5.1** A suggestion is an HTML file holding one or more parts written as in section 4. `from` points to the author's part, the content is the reader's version, and the template is the original they started with.
- **5.2** Nothing may be sent until the reader chooses to.
- **5.3** The author's tool must clean a suggestion as in 4.3, and must show each change for the author to accept or refuse.
- **5.4** A suggestion is merged with the same rules as section 3, so it still works if the author's page has changed since.

## 6. Working offline

- **6.1** Offline use is optional for the author.
- **6.2** A tool must show the newest version when the site can be reached, and use a kept copy only when it can't, or is very slow.
- **6.3** Pages marked `no-store` or `private` must not be kept.

## Changing this rulebook

Small fixes and clearer wording don't change the version number's first digit. Anything that would make an existing page behave differently does. New merge rules need a new example in `rules/cases.json`.
