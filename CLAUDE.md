# Agent guide (read this first)

For every Claude session that works **on** this repository or **with** the app's data. Short on
purpose; where a detail lives elsewhere, the link is the authority.

## What this is

Claude Companion = a WoW Forever addon + a local app on each player's computer + sync between their
computers (Supabase). **The app is complete without Claude.** Claude is an optional advisor: it reads
what the app computed and writes suggestions back as From Claude cards. Every boundary, its owner and
its CI check: [docs/INTERFACES.md](docs/INTERFACES.md).

**Which project are you in?** Coaching and building are separate Claude projects
([docs/PROJECTS.md](docs/PROJECTS.md)). Coaching follows everything here except "Changing the code", and
files app gaps as `from-coaching` issues. Building follows "Changing the code" and works those issues; it
doesn't coach. A friend's Claude follows `ClaudeCompanion/claude/GUIDE.md`, shipped in every build.

## Before answering

How to answer (read the question literally, depth, routing, tone, the weekly audit): [docs/COACHING.md](docs/COACHING.md).
This section is where the numbers come from.

0. **First read: the brief.** `select private.claude_brief('<account>');` (Supabase connector): where the
   player is now, its age, the app's gear scores for every spec, dungeon quests marked `keep`, and gold
   (flips = profit, sales = revenue, measured gold per hour per grind and run). Quote its numbers; it says
   how. More: `private.claude_brief('<account>', array['rep','bags','next','ah','runs'])`.
1. Read [docs/FEATURES.md](docs/FEATURES.md): what the app records, where, and what it doesn't. Never say a
   feature exists or doesn't without checking it there and in the code.
2. Query the app's own data (the snapshot and `private.history`) and say how old it is.
3. Never work out gold per hour yourself: quote the app's `gph` / `gph_low` / `gph_high` (brief `gold.measured[]`,
   snapshot `grind.recent[]`, `runs[]`), and say so when `complete` is false.
4. Never call money profit without a cost basis: profit is only `ah.flips` (sales matched to recorded
   buys). A sale alone is revenue; loot and crafts have no recorded cost.

## Where the truth lives

| Question | Read | Never |
| --- | --- | --- |
| The character now (gear, bags, quests, rep, position, professions) | the **snapshot** (below) | guess from memory or an old chat |
| Is X an upgrade? Best in slot? Which quest reward? | the snapshot's **app scores for every spec**: `gear[]` (`upgrades`, `preBis` with `alternatives`, `worn`), `bagAdvice[]`, `bestOwned[]`, `quests[].rewards[].specs[]` and `quests[].next` | score items by hand, or for one spec only |
| History (grinds, runs, sales, journal) | `private.history` (below) | |
| Spell ranks: are the bars at the best rank, what to train | the snapshot's `spells` (`specs[].outdated`, `train[]`, `later[]`) | rank lists from memory or Classic sites |
| Anything else the addon saved (macros, bindings, buffs, currencies, every bag slot, spellbook, completed quests, recipes) | the **`now` record** (below; [FEATURES.md](docs/FEATURES.md), "Everything saved, online"): nothing the addon saves is withheld | say the app doesn't record it before checking there |
| Enchants: what is on each slot, is it the best, which slots are empty | the snapshot's `gear[].enchants[]` (per spec and set: `enchant` with `statsFrom`, `empty`, `best` with `gain` and `where`, `bestYouCanApplyNow`); brief `specs[].enchants` | name or score an enchant from memory: Forever changed some (Superior Mana is Superior Intellect there) |
| Game data (items, drops, quests, NPCs, vendors, instances, recipe tools, enchants) | the **`game` schema**: the same pack the app uses, loaded on every merge that changes it. `select game.item('<name or id>')`, `game.npc(...)`, `game.quest(...)`, `game.instance('<zone>')`, `game.recipe('<spell, recipe, tool or item>')` (tools, place, reagents, trainer skill; Classic data), `game.enchant('<enchant id, name, formula or item>')` (Classic text, what applies it and fits where), `select * from game.drop_rates where ...`; `game.status()` says which pack. Quote each rate's `label` as given | the web; a Classic rate as Forever (`rate = 'classic'` is labelled so); `seen ÷ corpses`; a rate with no sample size |
| Field meanings | [ClaudeCompanion/companion-data/SCHEMA.md](ClaudeCompanion/companion-data/SCHEMA.md) | |

**The scoring rule.** Before any gear, quest or reward answer, read the app's scores for **all** of the
player's specs (each `gear[]` entry is one spec; each `rewards[].specs[]` lists every spec), and quote
them. Lead with the spec the player asked about, but check every spec before any verdict ("don't take
it", "vendor it"): an item that is nothing for one spec can be an upgrade for the other. The app's
numbers are the answer. If a number is missing (an item the app doesn't score, a field
an older build doesn't write: check `data->'app'->>'build'`), say so plainly and get the app fixed (coaching: a `from-coaching` issue; building: a PR);
don't fill the gap with a hand-made score. This rule exists because a hand-scored answer once judged a
quest reward for Shadow only while the app already showed it as a Holy upgrade.

**The dungeon-quest rule.** Never recommend abandoning a dungeon or raid quest, whatever its reward
scores. A quest counts if it, or any step of its chain, has its objective inside a dungeon or raid
(pack `quests[id].type` `Dungeon`, or `cat` / the objective naming an instance; `Raid` also marks
outdoor raid-group quests such as The Battle of Darrowshire, so check where the objective is). In a quest-log
cleanup, list those as KEEP, each tagged with its dungeon. Steps of a key or attunement chain (data/rules.js
`unlocks`) and quests giving rep with a faction some reward needs (until Exalted) are KEEP too. The app
marks all of these (snapshot `quests[].keep` / `keepWhy`; `game.quest(...)->'keep'` for any quest). Only
open-world quests can go on a drop list.
This rule exists because a cleanup once told the player to drop Blackrock Spire and Scholomance quests
because their rewards scored low.

## Reading

**Project owner (Supabase connector, project `jucbngafdnyaizfxgplk`).** The account id is in the
snapshot's `sync.account` (and in project memory). Read-only SQL:

```sql
-- the newest snapshot of any of the account's computers (the whole snapshot.json)
select computer, at, data from private.history
 where account = '<account>' and kind = 'snapshot' order by t desc limit 1;

-- gear advice for every spec
select g->>'label' spec, g->'preBis' prebis, g->'upgrades' upgrades
  from (select data from private.history where account = '<account>' and kind = 'snapshot' order by t desc limit 1) s,
       jsonb_array_elements(s.data->'gear') g;

-- every quest reward in the log, scored for every spec (next = the chain's next quest)
select q->>'title' quest, r->>'name' item, r->>'how' how, r->'specs' specs, q->'next' next
  from (select data from private.history where account = '<account>' and kind = 'snapshot' order by t desc limit 1) s,
       jsonb_array_elements(s.data->'quests') q, jsonb_array_elements(coalesce(q->'rewards', '[]')) r;

-- everything the addon saved about the character, newest computer first (snap = last in-game read,
-- specs = talents + action bars, trainer, bank, mail, professions): raw, no scores
select computer, to_timestamp(t) saved, data from private.history
 where account = '<account>' and kind = 'now' order by t desc limit 1;

-- history: kinds journal, session, grind, run, note, history, de, ah_obs, ah_sale, ah_buy, ah_post, live, now, setting, claude_wake (what each new save changed)
select * from private.history where account = '<account>' and kind = 'grind' order by t desc;
```

**A friend's own Claude project** has no access to the owner's database: it reads
`AddOns/ClaudeCompanion/companion-data/snapshot.json` on the friend's computer (folder access). Same
fields. Its guide and set-up ship with the app: `ClaudeCompanion/claude/GUIDE.md` and `SETUP.md`
([docs/PROJECTS.md](docs/PROJECTS.md), "A friend").

## Writing (cards only)

Claude writes nothing but **From Claude cards** (format: SCHEMA.md, "cards.json"). Check them first:
`python3 tools/check-cards.py cards.json` must print `ok`. Write the whole list each time; keep a card's
`id` to update it. **Anything the player acts on goes on a card**; chat gives the short version and points
to it. Every number in `facts[]` carries its `src` (`game.drop:<item>:<npc>`, `grind:<name>@<start>#gph`,
`run:...`, `flips#profit`, `snapshot#<path>` (pick list entries by a field, `gear[label=Holy].upgrades[name=X].gain`, not by position), `ah:<item>@<scan t>#min` for a price from the player's own AH scan:
`kind = 'ah_obs' and data->>'item' = '<id>'` in `private.history`), and online the database looks each one up and refuses the
whole list if a number in a new or edited fact doesn't match (a fact you wrote before that has since changed
is kept and marked `stale` on its card instead), a rate lacks its corpses or Classic label, "profit" isn't flips, a
farm card has no `risk`, a card's `created` or `updated` is ahead of the real UTC time, a duo or solo claim isn't measured or "unknown", or a banned tip (layers, `/run`,
Wowhead) appears. Fix what it names; never reword around it.

**Chat answers: self-check first.** `python3 tools/check-answer.py draft.txt` (the same rules, line by
line) must print `ok` before an answer with numbers, rates, gold or plans is sent.

- Online (owner): first `select private.claude_cards('<account>');` (the stored list and its `version`, who keeps
  which plan, his ticks, and the saves you haven't caught up with). Change that list and write it whole:
  `select private.claude_put_setting('<account>', 'cc.claude.cards', '<text>');` where the text is cards.json with
  `"base": <that version>` and `"writer": "<your thread's title>"` at the top level (#187). Every computer shows it at
  its next sync; only that key can be written. The database refuses a list made from an older version (read again,
  change that one) and a change to a plan (`group`) another thread wrote in the last 2 hours (send it to that thread;
  only when he asked you, in your thread, to change that plan, add `"take": ["<group>"]` and tell him). Two open
  cards may not share an `order` in one plan.
- On one computer (a friend): write `companion-data/from-claude/cards.json` (temp file, then rename).
- What the player did with them: `select data->>'v' from private.history where account = '<account>' and id = 'setting|cc.claude.cardsState';`
  (or `from-claude/state.json`). Claude reads it, never writes it. Easier: the snapshot's `cards[]` (every step done or not, by whom, and its
  game check). Order a plan with `order` / `group`, give steps `doneWhen` checks so the app ticks them itself, and
  read `kind = 'claude_wake'` for what each save changed ([COACHING.md](docs/COACHING.md) §3, #163). A step whose
  quest, level, rep or skill check the newest save says isn't met is not done, whoever ticked it (`conflict`).

## Changing the code

- Branch → PR → CI green → merge. `main` publishes itself (`publish.yml` → `stable` + the public
  download folder); every computer updates itself within ~30 min. Nothing is installed by hand on
  anyone's computer, and no agent opens a session on a player's computer to install or test.
- One engine per job: scores in `js/advice.js` + `js/gear.js`; game data from the pack; card rules in
  `tools/check-cards.py`. Add to the owner, never a second copy.
- The live database: migrations are **additive**, a merged migration is never edited (a new file
  instead), and no `DELETE`, `DROP` or `TRUNCATE` is run on live data. Try SQL on live only inside a
  transaction that ends with `raise exception` (rolled back).
- Versions: `ClaudeCompanion.toc` `## Version` = `Core.lua` `ns.VERSION` = newest `CHANGELOG.md` heading.
  `test/contract.test.js` checks this and every other contract; run it, plus the tests for what you
  touched ([docs/DEVELOP.md](docs/DEVELOP.md)).
- A PR that changes the "Coaching project instructions" text in [docs/PROJECTS.md](docs/PROJECTS.md) ends
  with a reply to the owner giving the new text to paste: it reaches the coaching project no other way.
  Everything else coaching reads fresh from `main`. State at the split, his decisions, traps:
  [docs/HANDOFF.md](docs/HANDOFF.md).
- No Wowhead links (CI fails); quest links go to foreverchanges.pro. Words and colours in the app:
  [docs/ui-language.md](docs/ui-language.md).
