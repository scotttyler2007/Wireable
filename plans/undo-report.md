# Undo system: memory and speed report

December 2026. This report follows up item 1 of `plans/code-health.md` ("Undo memory — URGENT") with
measurements from real projects and a concrete plan. No code has been changed.

## How it works today

All of it is in `js/model.js` (history section, around line 1831).

- An undo step is `{ snap, fx }`, where `snap` is `JSON.stringify(state.doc)`: the **whole drawing** as
  text.
- `checkpoint()` / `pushUndo()` push a step. There is a cap of 300 steps, with no limit on bytes.
- `undo()` / `redo()` stringify the current drawing onto the other stack, then `JSON.parse` the
  stored one and run `touch()`.
- `snapshot()` is also used as a general "did anything change?" token in about 100 places:
  `pushUndoIfChanged`, `snapshot() !== snap` checks, drag cancel (`dragPre` / `revertTo`), the
  inspector and notes focus handlers, the view safety net (`vw.good`), and the compare dialog's
  redraw signature.

## Measurements

These were measured with Node on the master drawings of the two largest projects. Browser numbers
will be similar.

| | S-Tec 55x + GTN 750 + dual G5 | GNS430W / GMA340 audio |
|---|---|---|
| Parts / wires / cables | 50 / 139 / 20 | 20 / 17 / 4 |
| One snapshot, as text | 145 KB | 85 KB |
| Share taken up by `comps` | 78% | 96% |
| Largest LRU on its own | 29 KB (13 KB of it is `ref`) | 49 KB |
| `JSON.stringify` / `JSON.parse` | about 1.0 ms / 1.2 ms | about 0.7 ms / 0.7 ms |
| Memory for 300 undo steps | **about 44 MB** | **about 51 MB** (see finding 3) |

**Speed is fine today.** Every snapshot pass takes about 1 ms, and a normal edit makes three to six
of them. The cost grows in step with drawing size, though, so a drawing 5–10 times larger would
start to feel it while dragging and typing.

**Memory is the real problem.** Each of the 300 steps holds a complete, almost identical copy of the
drawing. Small edits touch only one median part (about 115 bytes), so more than 99% of each step
repeats the step before it.

## Findings

### 1. Whole-document snapshots — the main cost
A step holds the whole drawing, so memory is *document size × steps*. Moving one ground symbol costs
the same 145 KB as rewiring a whole LRU.

### 2. Peak memory can be up to four times the 300-step figure
- The redo stack can be as long as the undo stack.
- While a view's tab is open (`enterView`, `js/views.js:1255`), the master's whole history is parked
  in `vw.mUndo` / `vw.mRedo`, and the view builds its own history of up to 300 steps beside it.

The worst case on the big project is roughly 44 MB × 4 ≈ 175 MB of strings.

### 3. A few non-ASCII characters double the size of every snapshot
V8 stores a string with one byte per character only when every character is Latin-1. The GNS430W
example has 9 `Ω` and 1 `⟷` in its template text. Those 10 characters make every 85 K-character
snapshot a two-byte string: 170 KB per step instead of 85 KB, which is how 300 steps reach about
51 MB. Pin functions such as "Ω" or "±" in user templates will do the same.

### 4. `ref` copies are frozen, yet they are re-saved in every step
Each LRU carries `ref`, the reference copy of its template that overrides are compared against
(13 KB of the 29 KB LRU). It does not change while you edit, yet every step saves it again.

### 5. Text comparison used as change detection
`pushUndoIfChanged` and the `snapshot() !== snap` checks (`js/interact.js:1680`,
`js/ui.js:1550`, `js/ui.js:1567`, `js/ui.js:2386`) stringify the whole drawing a second time and
compare 145 KB of text, even when nothing could have changed. The compare dialog's signature
(`js/ui.js:1575`) stringifies the drawing on every `emit()` while the dialog is open.

### 6. Repeated serialising on every edit
For one edit on the master, the drawing is:
1. stringified for the checkpoint;
2. stringified again and parsed back 400 ms later by `prjSaveNow` → `currentRecord`
   (`js/projects.js:146`, `js/projects.js:133`), only to be structured-cloned again by IndexedDB.

In a view, `settleView` (`js/views.js:1202`) also parses `vw.good`, stringifies `compareKey`
twice, and takes another snapshot.

## Suggestions, in order

### A. Quick wins (small, low risk; do these first)

1. **Byte budget.** Keep a running total of `snap.length` in `pushUndo`. While it is over a budget
   (for example 40 M characters), drop the oldest step, as well as at 300 steps. This puts a hard
   ceiling on memory today, before any other change. It takes about 5 lines.

2. **Keep snapshots one-byte.** In `snapshot()`, escape characters above U+00FF:
   `s.replace(/[Ā-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))`.
   The JSON is still valid and parses back to the same text, and the regex pass costs a fraction of
   a millisecond. Memory halves on any drawing with `Ω`, `±`, `⟷` and similar characters. One
   caveat: an edit that only swaps one of these characters still compares as a change, because the
   escaped text differs.

3. **Revision counter as a fast path.** Bump `state.rev` in `touch()` and `revertTo()`, and store it
   next to a snapshot. In `pushUndoIfChanged` and the `!==` checks, skip the step outright when
   `rev` hasn't moved (focus and blur with no typing, a drag that never moved). Only when `rev`
   moved, fall back to comparing the text, since an edit can put things back the way they were. Use
   `rev` alone for the compare dialog's signature.

4. **Save without the round trip.** In `prjSaveNow`, build the record from
   `structuredClone(masterDoc())`, or from the doc itself, since IndexedDB clones it, instead of
   `JSON.parse(json)`. Keep `json` only for the `lastJson` "changed?" check, or replace that with
   `rev` too.

Expected result: memory is capped and halved on non-ASCII drawings, and one or two whole-drawing
passes are saved per edit. Undo behaviour does not change at all.

### B. Per-object interned snapshots (the main fix)

This is the option `code-health.md` already recommends, and the numbers support it.

**Shape.** A snapshot becomes an opaque object instead of a string:

```js
{ head: '{"app":…,"version":…,"nextId":…}',   // everything except the arrays
  comps:  [str, str, …],                      // JSON of each part, in order
  wires:  [str, …],
  cables: [str, …] }
```

**Interning.** `snapshot()` stringifies each object (measured at 0.9 ms, the same as today). It then
looks up the previous snapshot's string for the same `id`. If the text is equal, it stores the
**previous string object** and lets the new one be garbage collected. Unchanged parts therefore cost
8 bytes (a pointer) per step instead of their full text.

**API stays the same.** `snapshot()`, `revertTo(snap)`, `pushUndo(snap)` and
`pushUndoIfChanged(snap)` keep their signatures. Add `sameSnap(a, b)` (compare `head` and each array
by reference first, then by text) and `snapDoc(snap)` (rebuild the doc). Only these few places
treat a snapshot as a string and need a change:
- `js/interact.js:1680`, `js/ui.js:1550`, `js/ui.js:1567`, `js/ui.js:2386`: `snapshot() !== snap`
  becomes `!sameSnap(snapshot(), snap)`, or simply `pushUndoIfChanged(snap)`;
- `js/views.js:1202`: `JSON.parse(vw.good)` becomes `snapDoc(vw.good)`;
- `js/views.js:1213`: `top.snap === vw.good` still works as an identity check.

`masterSnapshot()` and `prj.lastJson` in `js/projects.js` are about saving, not history. Leave them
as plain JSON.

**Expected memory, 300 steps, big project:**

| Kind of edit | Today | Interned | With `ref` shared (C) |
|---|---|---|---|
| Moving or labelling small parts or wires | 44 MB | about 0.6 MB | about 0.6 MB |
| Editing the 29 KB LRU every step | 44 MB | about 9 MB | about 5 MB |

Speed: snapshots cost the same, and undo/redo cost the same (`JSON.parse` of each piece, then
`reindex`). Run the 26-step interaction script before and after to check behaviour.

### C. Share frozen `ref` blobs

Inside the per-object step, stringify an LRU's `ref` on its own and intern it by content in a
`Map<string, string>`. Store it in the step as a separate field so it isn't repeated in every LRU
string. Alternatively, move `ref` out of the comp into a doc-level table keyed by template
`id@version`. That is a file-format change, so the in-memory version is the safer one to try first.

### D. Later, only if drawings grow 10× or more

- **Dirty tracking.** If `touch()` knew which objects an edit touched, `snapshot()` would only need
  to stringify those, which turns a 1 ms whole-drawing pass into microseconds. This is a large
  change: every mutation site would have to mark what it touched, and missing one silently breaks
  undo. Not worth it at today's sizes.
- **Compressing old steps** (`CompressionStream`) or **command/inverse-command undo**. Both are big
  rewrites with more risk than benefit, given what A–C achieve.

## Recommended path

1. A1–A4 in one small change. This makes memory safe right away.
2. B, then C, as a second change, checked with the 26-step interaction script and a heap snapshot
   (DevTools → Memory) after 300 edits on the S-Tec GTN 750 project. Target: under 10 MB of undo
   history.
