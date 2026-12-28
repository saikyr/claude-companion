#!/usr/bin/env python3
"""Validation tests for the game-data pack. Exit code 1 if any check fails.

  python3 -I test_pack.py <gamedata.js> [ClaudeCompanion.lua SavedVariables, optional]

1. Shape: every row has the fields the app reads, with the right types.
2. Known facts, each checked by hand against the source page when the test was written.
3. Coverage floors: a broken download or a changed page layout shows up as a collapse here.
4. With a SavedVariables file: the pack's stats against the game's own tooltips for every
   item the player has seen, and pack coverage of the player's quest log.
"""
import json, re, sys

PACK = sys.argv[1]
SAVE = sys.argv[2] if len(sys.argv) > 2 else None
s = open(PACK, encoding='utf-8').read()
G = json.loads(s[s.index('=') + 1:s.rstrip().rindex(';')])
fails, passes = [], 0


def check(ok, msg):
    global passes
    if ok: passes += 1
    else: fails.append(msg)


# ---------------------------------------------------------------- 1. shape
check(G.get('v') == 2, 'pack version is 2')
bad = [k for k, r in G['items'].items() if not (isinstance(r, list) and len(r) == 13 and isinstance(r[0], str) and r[0]
       and isinstance(r[8], list) and isinstance(r[10], list) and r[11] in ('', 'e', 'f'))]
check(not bad, f'item rows well formed ({len(bad)} bad, e.g. {bad[:3]})')
bad = [k for k, rows in G['src'].items() for r in rows if not (len(r) == 13 and r[10] in ('f', 'c') and r[11] in ('', 'm', 'c'))]
check(not bad, f'source rows well formed ({len(bad)} bad, e.g. {bad[:3]})')
bad = [k for k, q in G['quests'].items() if not q.get('t') or any(len(w) != 6 for w in q.get('from', []) + q.get('to', []))]
check(not bad, f'quest rows well formed ({len(bad)} bad, e.g. {bad[:3]})')
bad = [k for k, q in G['quests'].items() if '#' in str(q.get('t')) or 'object Object' in json.dumps(q)]
check(not bad, f'no placeholder quest titles or [object Object] ({len(bad)}, e.g. {bad[:3]})')
bad = [k for k, rows in G['src'].items() for r in rows if r[3] is not None and not (0 < r[3] <= 100)]
check(not bad, f'drop chances are percentages in (0, 100] ({len(bad)} bad)')

# ---------------------------------------------------------------- 2. known facts
it = G['items']
st = lambda i: dict((a, b) for a, b in it[str(i)][8])
# endgametools 17710 (build 1.60.1.71037): +11 Int, 2 mp5, healing 116 / damage 38; game tooltip agrees
dv = (G.get('sets') or {}).get('182') or []
check(len(dv) == 4 and dv[0] == 'Vestments of the Devout' and len(dv[1]) == 8 and dv[3] & 16 and any(b[0] == 6 for b in dv[2]),
      'item sets: Vestments of the Devout has 8 pieces, 6-piece bonus, and is a Priest set')
# #13: a bonus carries its stats (packs built before it have only the text): 3 pieces, spell power 18; a proc, none
b3 = next((b for b in dv[2] if b[0] == 3), [])
b4 = next((b for b in dv[2] if b[0] == 4), [])
check(len(b3) < 3 or (dict(map(tuple, b3[2])) == {45: 18} and b4[2] == []), f'set bonus stats: Devout (3) spell power 18, (4) a proc has none ({b3}, {b4})')
check(st(17710).get(41) == 116 and st(17710).get(42) == 38 and st(17710).get(43) == 2 and st(17710).get(5) == 11,
      f'Charstone Dirk stats {st(17710)}')
check(it['17710'][11] == 'e', 'Charstone Dirk tooltip comes from endgametools')
# endgametools' page around the tooltip is not the item's (28 Dec 2026: a rank badge above it, a comparison panel below)
bad = [(k, l) for k, r in it.items() if len(r) > 10 and isinstance(r[10], list) for l in r[10]
       if re.match(r'^(?:Better\sthan\s)?No\.\s\d+$', l) or re.match(r'^(?:Level\s\d+|Pre-raid|Raids)(?:\s·\sPvP)?$', l) or l in ('Is it right for you?', 'Your BiS list', 'item value', 'Even better')]
check(not bad, f"no tooltip holds the page's rank badge or comparison panel ({len(bad)}, e.g. {bad[:3]})")
# Forever's client writes its hit rating as "Improves your chance to hit by 1.0%" since Dec 2026: read back as
# 10 hit rating, which counts for spells (22403, a Shadow BiS pick in test/web/bis-lists.test.js: Diana's Pearl Necklace,
# named Nacreous Shell Necklace by the sources since 21 Dec, as the newer clients name it)
check(st(22403).get(31) == 10 and 117 not in st(22403), f"22403 (Nacreous Shell / Diana's Pearl Necklace) has 10 hit rating {st(22403)}")
# a lower-case "+1% spell crit" line is read (#123): Eye of the Beast, "Critical Strike with Spells by 1%"
check(st(13968).get(21) == 1, f'Eye of the Beast has 1% spell crit {st(13968)}')
# Forever's own T0.5 pieces keep their ForeverDB stats when endgametools has no page (Virtuous Epaulets)
check(st(226955).get(45) and st(226955).get(31), f'Virtuous Epaulets has spell power and hit {st(226955)}')
q64 = G['quests']['64']
check(q64['t'] == 'The Forgotten Heirloom' and q64['from'][0][1] == 'Farmer Furlbrow' and q64['from'][0][2] == 'Westfall',
      f"quest 64 giver {q64.get('from')}")
check(G['quests']['272'].get('side') == 'Alliance', "quest 272 (Night Elf + Skyborne Alliance) is Alliance")
check(any(r[0] == 'drop' and r[1] == 'Princess Theradras' for r in G['src'].get('17710', [])), 'Charstone Dirk drops from Princess Theradras')
check(all(q.get('t') for q in G['quests'].values()), 'every quest has a title')
npc = G.get('npcs') or {}
# QuestieDB Forever npc 1261: Veron Amberstill, Ram Breeder, level 10, Dun Morogh 63.5, 50.6 (same as quest 7674's giver)
v = npc.get('1261') or []
check(v[:2] == ['Veron Amberstill', 10] and v[4] == 'Ram Breeder' and v[5] == 'Dun Morogh' and v[6][:1] == [[63.5, 50.6]],
      f'npc 1261 Veron Amberstill {v}')
check((npc.get('9019') or [''])[0] == 'Emperor Dagran Thaurissan', 'npc 9019 is Emperor Dagran Thaurissan (BRD)')

# ---------------------------------------------------------------- 3. coverage floors
n = lambda c: sum(1 for x in c)
gear_e = n(r for r in it.values() if r[11] == 'e' and r[9] in (2, 4))
check(gear_e > 10000, f'endgametools tooltips for >10,000 items (got {gear_e})')
check(len(G['quests']) > 6000, f'>6,000 quests (got {len(G["quests"])})')
check(len(G['src']) > 15000, f'>15,000 items with sources (got {len(G["src"])})')
fq = n(q for q in G['quests'].values() if q.get('origin') == 'f')
check(fq > 1500, f'>1,500 Forever-only quests (got {fq})')
check(len(npc) > 15000, f'>15,000 NPCs (got {len(npc)})')
# ForeverDB 17059 Plans: Dark Iron Reaver: teaches spell 20890 (the Reaver's craft), needs Thorium Brotherhood Honored
check((G.get('teach') or {}).get('17015') == [[17059, 300]] and (G.get('req') or {}).get('17059') == ['Thorium Brotherhood', 6],
      'Dark Iron Reaver: recipe Plans: Dark Iron Reaver (skill 300), Thorium Brotherhood Honored')
# standings as Forever's tooltips give them (#129): 6 Honored, 7 Revered
R = G.get('req') or {}
check(R.get('19445') == ['Timbermaw Hold', 6] and R.get('19447') == ['Argent Dawn', 7] and R.get('22392') == ['Timbermaw Hold', 5]
      and all(5 <= v[1] <= 8 for v in R.values()),
      f"rep gates: Weapon - Agility Honored, Bracer - Healing Revered, 2H Weapon - Agility Friendly ({R.get('19445')}, {R.get('19447')}, {R.get('22392')})")
# consumables carry what they do (#91): the Forever client's tooltip, Use: line included
cons = [r for r in it.values() if r[9] == 0]
cons_use = n(r for r in cons if any(str(l).startswith('Use:') for l in (r[10] or [])))
check(cons_use > 1200, f'>1,200 consumables with their Use: tooltip (got {cons_use} of {len(cons)})')
check(any(str(l).startswith('Use: Increases damage done by magical spells') for l in (it.get('13512') or [None] * 11)[10] or []),
      'Flask of Supreme Power says what it does')
# set bonuses with stats (#13): Vestments of the Devout 3 pieces +18 spell power, 6 pieces 8 mp5, 2 pieces +8 all resistances
dev = next((v for v in (G.get('sets') or {}).values() if v[0] == 'Vestments of the Devout'), None)
bon = {b[0]: b[2] for b in (dev or [None, None, []])[2]}
check(dev and bon.get(3) == [[45, 18]] and bon.get(6) == [[43, 8]] and len(bon.get(2) or []) == 5 and bon.get(4) == [],
      f'Vestments of the Devout bonuses with their stats, a proc with none ({bon})')
check(len(G.get('teach') or {}) > 1000, f">1,000 crafted items with a recipe item (got {len(G.get('teach') or {})})")
# every profession recipe's tools and place (#145, VMaNGOS, Classic): the player found in game (25 Nov) that Enchant 2H
# Weapon - Major Intellect needs a Runed Arcanite Rod; the Dark Iron Reaver a Blacksmith Hammer at the Black Anvil,
# taught by Plans: Dark Iron Reaver
RC = G.get('recipes') or {}
check((RC.get('20036') or [None] * 3)[:3] == ['Enchant 2H Weapon - Major Intellect', 'Enchanting', [16207]],
      f"Enchant 2H Weapon - Major Intellect needs a Runed Arcanite Rod ({RC.get('20036')})")
check((RC.get('20890') or [])[:6] == ['Dark Iron Reaver', 'Blacksmithing', [5956], 'The Black Anvil', [17059], [17015]],
      f"Dark Iron Reaver: Blacksmith Hammer, The Black Anvil, Plans: Dark Iron Reaver, makes the Reaver ({RC.get('20890')})")
check((RC.get('18560') or [None] * 4)[3] == 'Moonwell', f"Mooncloth is made at a Moonwell ({RC.get('18560')})")
# an item with many drop sources keeps the recipe that makes it (Copper Modulator); skill ranks are not recipes
check(4363 in (RC.get('3926') or [None] * 6)[5] and (RC.get('3926') or [None] * 3)[2] == [5956, 6219],
      f"Copper Modulator: made by its recipe, with a Blacksmith Hammer and an Arclight Spanner ({RC.get('3926')})")
check(not [v for v in RC.values() if v[0] in ('Mining', 'Herb Gathering', 'Fishing', 'Find Minerals', 'Smelting')], 'skill ranks and tracking are not recipes')
bad = [k for k, v in RC.items() if not (isinstance(v, list) and len(v) == 8 and v[0] and v[1] and all(str(t) in it for t in v[2])
                                       and isinstance(v[6], list) and all(len(g) == 2 and g[1] > 0 for g in v[6]) and (v[7] is None or v[7] >= 0))]
check(not bad, f'recipe rows well formed, every tool an item in the pack ({len(bad)} bad, e.g. {bad[:3]})')
check(len(RC) > 1250 and n(v for v in RC.values() if v[2]) > 500 and n(v for v in RC.values() if 16207 in v[2]) >= 30,
      f">1,250 recipes, >500 with tools, >=30 needing a Runed Arcanite Rod (got {len(RC)}, {n(v for v in RC.values() if v[2])})")
# each recipe's reagents and the skill a trainer teaches it at (#147): Superior Mana from a trainer at 230; Greater Stats
# only from its formula; Charred Wolf Meat comes with Cooking
check((RC.get('13917') or [None] * 8)[6:] == [[[11175, 1], [11174, 2]], 230], f"Enchant Chest - Superior Mana: its reagents, a trainer at 230 ({RC.get('13917')})")
check((RC.get('20025') or [None] * 8)[7] is None and (RC.get('20025') or [None] * 5)[4], f"Enchant Chest - Greater Stats: no trainer, a formula teaches it ({RC.get('20025')})")
check((RC.get('2538') or [None] * 8)[7] == 0, f"Charred Wolf Meat comes with Cooking ({RC.get('2538')})")
check(n(v for v in RC.values() if v[6]) == len(RC) and n(v for v in RC.values() if v[7] is not None) > 400,
      f"every recipe has reagents, >400 come from a trainer (got {n(v for v in RC.values() if v[7] is not None)})")
# every permanent enchant (#147): which formulas and items apply it, each with the items it fits
EN = G.get('enchants') or {}
check((EN.get('913') or [None])[0] == 'Superior Mana' and '+65 mana' in (EN.get('913') or ['', ''])[1] and [13917, 4, 31, 1048608] in (EN.get('913') or [0, 0, []])[2],
      f"enchant 913: Superior Mana, its Classic text, its formula fits chest and robe ({EN.get('913')})")
check(any(x[0] == 20078 and x[3] == 8 for x in (EN.get('2604') or [0, 0, [], []])[3]), f"enchant 2604: the Zandalar Signet of Serenity applies it to shoulders ({EN.get('2604')})")
check({x[3] for x in (EN.get('851') or [0, 0, []])[2]} >= {512, 256}, f"enchant 851: one enchant, a bracer formula and a boots formula ({EN.get('851')})")
check('$' not in (EN.get('803') or ['', ''])[1] and '40' in (EN.get('803') or ['', ''])[1], f"a description's numbers are filled in (Fiery Weapon: {(EN.get('803') or ['', ''])[1]})")
bad = [k for k, v in EN.items() if not (len(v) == 4 and v[0] and (v[2] or v[3]) and all(str(x[0]) in RC for x in v[2]) and all(str(x[0]) in it for x in v[3]))]
check(not bad and len(EN) > 140 and not [v for v in EN.values() if re.match(r'(QA|Test |zz)', v[0])],
      f">140 enchants, each applied by a pack recipe or item, no test enchants ({len(EN)}; {len(bad)} bad, e.g. {bad[:3]})")

# Forever's own enchanting recipes (#175): Enchant Necklace - Healing Power (spell 1249058), taught by its formula 249503, with
# ForeverDB's reagents. A pack built before #175 has no fench: the next weekly rebuild adds it.
if 'fench' in G:
    FE = G['fench']
    nh = FE.get('1249058') or []
    check(len(nh) == 6 and nh[0] == 'Enchant Necklace - Healing Power' and 249503 in nh[2] and len(nh[3]) >= 3 and 'Healing' in nh[1],
          f"fench: Enchant Necklace - Healing Power, its formula, Forever's reagents and text ({nh})")
    check(len(FE) > 50 and not [k for k, v in FE.items() if not (len(v) == 6 and v[0].startswith('Enchant ') and all(len(x) == 2 for x in v[3]))],
          f"fench: >50 enchanting recipes, each with its reagents as [item, count] ({len(FE)})")

# what a vendor asks besides gold (#151): Forever's Formula: Enchant 2H Weapon - Mighty Healing Power (249526) sells for 240 Merchant's
# Favor, at Honored with each side's trade faction (Alynsia, Alliance; Beneris, Horde); a row with a cost shows no gold price
VD = {v[0]: v for v in (G.get('vend') or {}).get('249526') or []}
aly, ben = VD.get('Alynsia') or [None] * 10, VD.get('Beneris') or [None] * 10
check(len(aly) > 9 and aly[8] == "240 Merchant's Favor" and aly[9] == ['Azeroth Commerce Authority', 6],
      f"Alynsia sells Formula: Enchant 2H Weapon - Mighty Healing Power for 240 Merchant's Favor at Honored ({aly})")
check(len(ben) > 9 and ben[8] == "240 Merchant's Favor" and ben[9] == ['Durotar Supply and Logistics', 6],
      f"Beneris sells it for the same at Honored with the Horde trade faction ({ben})")
VR = [r for lst in (G.get('vend') or {}).values() for r in lst]
bad = [r[8] for r in VR if len(r) > 8 and r[8] and re.search(r' (Requires|Enchanting|Cooking|Alchemy|Blacksmithing|Leatherworking|Tailoring|Engineering|First Aid|Fishing)$', r[8])]
check(not bad, f"a vendor's price is the price only, not the profession or Requires after it ({len(bad)}, e.g. {bad[:3]})")
bad = [r[8] for r in VR if len(r) > 8 and r[8] and re.search(r' (Where|Item ID|From|Keep)\b', r[8])]
check(not bad, f"a vendor's price is never the page's next heading ({len(bad)}, e.g. {bad[:3]}; 28 Dec: \"60 Where\", \"2026 Item ID\")")
check(n(r for r in VR if len(r) > 8 and r[8]) > 20, f">20 vendor rows with a cost besides gold (got {n(r for r in VR if len(r) > 8 and r[8])})")

# ---------------------------------------------------------------- 4. the player's own game data
GAME = {'ITEM_MOD_AGILITY_SHORT': 3, 'ITEM_MOD_STRENGTH_SHORT': 4, 'ITEM_MOD_INTELLECT_SHORT': 5,
        'ITEM_MOD_SPIRIT_SHORT': 6, 'ITEM_MOD_STAMINA_SHORT': 7, 'ITEM_MOD_SPELL_HEALING_DONE_SHORT': 41,
        'ITEM_MOD_SPELL_DAMAGE_DONE_SHORT': 42, 'ITEM_MOD_MANA_REGENERATION_SHORT': 43, 'ITEM_MOD_SPELL_POWER_SHORT': 45,
        'ITEM_MOD_FIRE_DAMAGE_DONE_SHORT': 110, 'ITEM_MOD_SHADOW_DAMAGE_DONE_SHORT': 111,
        'ITEM_MOD_FROST_DAMAGE_DONE_SHORT': 112, 'ITEM_MOD_ARCANE_DAMAGE_DONE_SHORT': 113,
        'ITEM_MOD_NATURE_DAMAGE_DONE_SHORT': 114, 'ITEM_MOD_HOLY_DAMAGE_DONE_SHORT': 115,
        'ITEM_MOD_FIRE_RESISTANCE_SHORT': 101, 'ITEM_MOD_FROST_RESISTANCE_SHORT': 102,
        'ITEM_MOD_NATURE_RESISTANCE_SHORT': 103, 'ITEM_MOD_SHADOW_RESISTANCE_SHORT': 104,
        'ITEM_MOD_ARCANE_RESISTANCE_SHORT': 105, 'RESISTANCE0_NAME': 100, 'ITEM_MOD_HIT_RATING_SHORT': 31,
        'ITEM_MOD_CRIT_RATING_SHORT': 32, 'ITEM_MOD_ATTACK_POWER_SHORT': 38, 'ITEM_MOD_DEFENSE_SKILL_RATING_SHORT': 12,
        'ITEM_MOD_DODGE_RATING_SHORT': 13, 'ITEM_MOD_PARRY_RATING_SHORT': 14, 'ITEM_MOD_BLOCK_RATING_SHORT': 15}
report = {}
if SAVE:
    import lupa.lua51 as L
    lua = L.LuaRuntime()
    lua.execute(open(SAVE, encoding='utf-8', errors='replace').read())

    def conv(o):
        if L.lua_type(o) == 'table': return {str(k): conv(v) for k, v in o.items()}
        return o
    db = conv(lua.globals().ClaudeCompanionDB)
    compared, mism, plain = 0, [], 0
    for link, rec in (db.get('items') or {}).items():
        m = re.match(r'item:(\d+):([^:]*):(?:[^:]*:){4}([^:]*)', link)
        if not m or not rec.get('stats'): continue
        iid, ench, suffix = m[1], m[2], m[3]
        row = it.get(iid)
        if not row or row[11] != 'e': continue
        bonus = re.search(r':1:(\d{5}):', link)            # random-enchantment bonus ("of the Owl") changes stats
        if ench or suffix or bonus: continue
        want = {GAME[k]: v for k, v in rec['stats'].items() if k in GAME}
        if 15 in want: want.pop(15)                         # block rating vs shield block value differ by design
        have = dict((a, b) for a, b in row[8])
        diff = {k: (v, have.get(k)) for k, v in want.items() if have.get(k) != v}
        compared += 1
        if diff: mism.append((rec.get('name'), diff))
    report['stats_compared_with_game'] = compared
    report['stats_mismatch'] = mism
    check(compared >= 20 and len(mism) <= max(2, compared // 50),
          f'pack stats match the game tooltips ({compared} compared, {len(mism)} differ: {mism[:4]})')
    seen_q = {}
    for ch in (db.get('chars') or {}).values():
        for q in ((ch.get('snap') or {}).get('quests') or {}).values():
            if isinstance(q, dict) and q.get('id'): seen_q[str(q['id'])] = q.get('title')
    inpack = [i for i in seen_q if i in G['quests']]
    withto = [i for i in inpack if G['quests'][i].get('to')]
    report['log_quests'] = len(seen_q); report['log_quests_in_pack'] = len(inpack); report['log_quests_with_turnin'] = len(withto)
    report['log_quests_missing'] = [(i, seen_q[i]) for i in seen_q if i not in G['quests']]
    check(len(inpack) == len(seen_q), f'every quest in the log is in the pack (missing {report["log_quests_missing"]})')
    titles = [(i, seen_q[i], G['quests'][i]['t']) for i in inpack if seen_q[i] and G['quests'][i]['t'] != seen_q[i]]
    report['log_title_mismatch'] = titles
    check(not titles, f'quest titles match the game ({titles[:4]})')

print(json.dumps(report, indent=1, ensure_ascii=False))
print(f'{passes} passed, {len(fails)} failed')
for f_ in fails: print('FAIL:', f_)
sys.exit(1 if fails else 0)
