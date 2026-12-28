#!/usr/bin/env python3
"""Parse endgametools WoW Forever item pages into one JSON file.

  python3 -I egt_parse.py <dir of <id>.html> <out egt.json>

Per item: {tip: [tooltip lines exactly as the page shows them, name excluded],
           q, slot, type, il, rl, bind, sell (copper), build, st: {statId: value}, unparsed: [lines]}
A page that is missing or is not a WoW Forever item page is recorded under "_missing".
"""
import glob, html, json, os, re, sys

SRC, OUT = sys.argv[1], sys.argv[2]
QUAL = {'Poor': 0, 'Common': 1, 'Uncommon': 2, 'Rare': 3, 'Epic': 4, 'Legendary': 5, 'Artifact': 6, 'Heirloom': 7}
BASE = {'Agility': 3, 'Strength': 4, 'Intellect': 5, 'Spirit': 6, 'Stamina': 7}
RES = {'Fire': 101, 'Frost': 102, 'Nature': 103, 'Shadow': 104, 'Arcane': 105}
SCHOOL = {'Fire': 110, 'Shadow': 111, 'Frost': 112, 'Arcane': 113, 'Nature': 114, 'Holy': 115}

# (regex, handler(match) -> {statId: value}); first match wins. Ids follow ITEM_MOD where one exists;
# 100+ are the pack's own ids for armor, resistances and single-school spell damage.
EQUIP = [
    (r'^Equip: Increases spell power by (\d+)', lambda m: {45: int(m[1])}),
    (r'^Equip: Increases attack power by (\d+)', lambda m: {38: int(m[1])}),
    (r'^Equip: Increases defense skill by (\d+)', lambda m: {12: int(m[1])}),
    (r'^Equip: Increases your armor by (\d+)', lambda m: {100: int(m[1])}),
    (r'^Equip: Increases your hit by (\d+)', lambda m: {31: int(m[1])}),
    (r'^Equip: Increases your critical strike by (\d+)', lambda m: {32: int(m[1])}),
    (r'^Equip: Increases your dodge by (\d+)', lambda m: {13: int(m[1])}),
    (r'^Equip: Increases your parry by (\d+)', lambda m: {14: int(m[1])}),
    (r'^Equip: Increases your shield block by (\d+)', lambda m: {15: int(m[1])}),
    (r'^Equip: Increases your expertise by (\d+)', lambda m: {37: int(m[1])}),
    (r'^Equip: Increases spell piercing by (\d+)', lambda m: {47: int(m[1])}),
    (r'^Equip: Increases (\w+) damage done by up to (\d+)', lambda m: {SCHOOL[m[1].title()]: int(m[2])} if m[1].title() in SCHOOL else None),
    (r'healing done by up to (\d+) and damage done by up to (\d+)', lambda m: {41: int(m[1]), 42: int(m[2])}),
    (r'damage and healing done by magical spells and effects by up to (\d+)', lambda m: {45: int(m[1])}),
    (r'healing done by spells and effects by up to (\d+)', lambda m: {41: int(m[1])}),
    (r'healing done by magical spells and effects by up to (\d+)', lambda m: {41: int(m[1])}),
    (r'Increases damage done by magical spells and effects by up to (\d+)', lambda m: {42: int(m[1])}),
    (r'damage done by (\w+) spells and effects by up to (\d+)', lambda m: {SCHOOL[m[1]]: int(m[2])} if m[1] in SCHOOL else None),
    (r'(?i)restores (\d+) mana per 5 sec', lambda m: {43: int(m[1])}),
    (r'(?i)restores (\d+) health per 5 sec', lambda m: {46: int(m[1])}),
    # since Dec 2026 endgametools capitalises some words ("Restores 2 Mana per 5 sec.", "Dodge", "Block Value",
    # "Your spells pierce 10 Magical Resistance"), which read as nothing and cost Charstone Dirk its mp5
    # the client writes these % lines in either case ("Critical Strike with Spells": Eye of the Beast), so they
    # alone ignore case; ranged-only hit ("with ranged weapons") has no stat of its own and stays unparsed
    (r'(?i)critical strike with spells by ([\d.]+)%', lambda m: {21: float(m[1])}),
    (r'(?i)critical strike with melee and ranged attacks by ([\d.]+)%', lambda m: {116: float(m[1])}),
    (r'critical strike by ([\d.]+)%', lambda m: {116: float(m[1])}),
    (r'chance to hit with spells by ([\d.]+)%', lambda m: {18: float(m[1])}),
    # Forever's client (build 1.60.1.71542, Dec 2026) writes its hit rating as a percentage, 10 rating per 1%
    # (339 of 339 items read "Increases your hit by 10" on 30 Nov and "...chance to hit by 1.0%" on 21 Dec), and
    # that rating counts for spells and attacks alike, so it is read back as the rating (31), not as melee-only hit
    (r'chance to hit by ([\d.]+)%', lambda m: {31: round(float(m[1]) * 10)}),
    (r'magical resistances of your spell targets by (\d+)', lambda m: {47: int(m[1])}),
    (r'(?i)your spells pierce (\d+) magical resistance', lambda m: {47: int(m[1])}),
    (r'^Equip: \+(\d+) Attack Power\.?$', lambda m: {38: int(m[1])}),
    (r'Increased Defense \+(\d+)', lambda m: {12: int(m[1])}),
    (r'(?i)chance to dodge an attack by ([\d.]+)%', lambda m: {118: float(m[1])}),
    (r'(?i)chance to parry an attack by ([\d.]+)%', lambda m: {119: float(m[1])}),
    (r'(?i)chance to block attacks with a shield by ([\d.]+)%', lambda m: {120: float(m[1])}),
    (r'(?i)block value of your shield by (\d+)', lambda m: {48: int(m[1])}),
]
LINE = [
    (r'^\+(\d+) (Agility|Strength|Intellect|Spirit|Stamina)$', lambda m: {BASE[m[2]]: int(m[1])}),
    (r'^\+(\d+) (Fire|Frost|Nature|Shadow|Arcane) Resistance$', lambda m: {RES[m[2]]: int(m[1])}),
    (r'^\+(\d+) All Resistances$', lambda m: {k: int(m[1]) for k in RES.values()}),
    (r'^(\d+) Armor$', lambda m: {100: int(m[1])}),
]


def lines_of(h):
    t = re.sub(r'<script.*?</script>', '', h, flags=re.S)
    t = re.sub(r'<style.*?</style>', '', t, flags=re.S)
    t = re.sub(r'<[^>]+>', '\n', t)
    return [html.unescape(l).strip() for l in t.split('\n') if l.strip()]


SET_RX = re.compile(r'^\((\d+)\) Set: (.+)$')


def set_stats(text):
    """A set bonus line's stats (#13): "+20 Attack Power." and "Increases healing done by ... up to 44." read as
    the same item stat lines an Equip: line or a base stat line would be; an effect (a proc, a % to Fear) gives none."""
    t = text.rstrip('.')
    # a proc or a buff for a while ("Chance on hit to ... for 10 sec", "when struck"): an effect, not a stat;
    # "Improves your chance to hit by 1%" is a stat
    if re.search(r'(?i)\bchance on\b|\ba chance\b|\bhas a \d+% chance\b|when struck|for \d+ (sec|min)', t):
        return None
    m = re.match(r'healing done by spells and effects by up to (\d+) and damage done by spells and effects by up to (\d+)', t.split('Increases ', 1)[-1])
    if m: return {41: int(m[1]), 42: int(m[2])}
    m = re.match(r'^\+(\d+) Armor$', t)   # a bonus writes armor with a plus, an item's armor line without
    if m: return {100: int(m[1])}
    for rx, fn in LINE:
        m = re.search(rx, t)
        if m: return fn(m)
    for rx, fn in EQUIP:
        m = re.search(rx, 'Equip: ' + t)
        if m: return fn(m)
    return None


STANDINGS = ('Friendly', 'Honored', 'Revered', 'Exalted')
COIN = re.compile(r'(Gold|Silver|Copper)\b')


def vendors(lines):
    """The page's vendor blocks (#151): "Vendor Alynsia Enchanter · Redridge Mountains 11.2, 71.4 · Alliance 240 Merchant's
    Favor Requires Azeroth Commerce Authority - Honored · Enchanting (300)", one per vendor, as {text (the block, joined),
    cost: "240 Merchant's Favor" (a price that isn't gold), rep: [faction, standing]}. A block starts at a line that is
    "Vendor" or starts "Vendor " (a title such as "Pet Vendor" doesn't), and ends at the next one or at the page's note
    on a currency ("Merchant's Favor: 312 recipes ..."). The vendor's name is matched by build.py, which knows it (a name
    can have spaces and a title follows it)."""
    blocks = []
    for l in lines:
        if l == 'Vendor' or l.startswith('Vendor '):
            blocks.append([l[7:]] if l != 'Vendor' else [])
        elif blocks and re.match(r"^[^·]+: \d", l):
            blocks.append(None)                        # the section's notes after the vendors: no block takes them
        elif blocks and blocks[-1] is not None:
            blocks[-1].append(l)
    out = []
    for b in blocks:
        if not b: continue
        t = re.sub(r'\s+', ' ', ' '.join(b)).strip()      # no-break spaces on the page (a number and its name) read as spaces
        r = re.search(r'(?:^| )Requires (.+?) - (' + '|'.join(STANDINGS) + r')\b', t)
        head = t[:r.start()] if r else t
        # the price: a whole number and a name that isn't a coin (coordinates are "11.2, 71.4", never followed by a name)
        cost = None
        # (not the profession after it, "Enchanting (300)", nor a Requires line that names no standing)
        for c in re.finditer(r"(?:^|(?<=[\s·]))(\d[\d,]*) ((?!Requires\b)[A-Z][\w'’-]*\b(?! \()(?: (?:of |the )?(?!Requires\b)[A-Z][\w'’-]*\b(?! \())*)", head):
            if not COIN.match(c[2]): cost = f'{c[1]} {c[2]}'.replace('’', "'"); break
        # a gold price ("5 Gold", "1 Gold 50 Silver", "75 Silver"), in copper, for the vendors ForeverDB has no price for (#157)
        gold = None
        for g in re.finditer(r'(?:(?<=[\s·])|^)(\d+ (?:Gold|Silver|Copper)(?: \d+ (?:Silver|Copper))*)\b', head):
            gold = sum(int(n) * {'Gold': 10000, 'Silver': 100, 'Copper': 1}[u] for n, u in re.findall(r'(\d+) (Gold|Silver|Copper)', g[1])); break
        out.append({'text': t, 'cost': cost, 'gold': gold, 'rep': [r[1].strip(), r[2]] if r else None})
    return out


STOP = ('Bosses and quests from the', 'From the WoW Forever client', 'Where to find it', 'Keep going',
        'In the BiS list of', 'Worth getting on the leveling route', 'Numbers from', 'Which one:',
        'Where it comes from', 'Who gives it, and where',          # endgametools' page layout of 22 Nov 2026
        'Item ID', 'Sell price')       # 28 Dec 2026: "Where it comes from: as of November 22, 2026", then the Item ID block,
                                       # follow the vendors (they had run into the vendor's price: "60 Where", "2026 Item ID")


BADGE = re.compile(r'^(?:Better\sthan\s)?No\.\s\d+$')     # the page writes "No.\u00a01" (no-break space)
BADGE_FOR = re.compile(r'^(?:Level\s\d+|Pre-raid|Raids|PvP|PvE)(?:\s·\s(?:PvP|PvE))*$')   # the line under it: where it ranks
PANEL = {'Is it right for you?', 'Your BiS list', 'Even better', 'Right behind', 'item value', 'Not for your spec.'}


def parse(h):
    L = lines_of(h)
    if 'Item ID' not in L or 'Copied' not in L:
        return None
    a = L.index('Copied') + 1
    b = min([L.index(x) for x in ('Sell price', 'Item ID', 'How to get it') if x in L[a:]] or [len(L)])
    tip = L[a:b]
    # the page's own notes can sit inside the tooltip block ("Numbers from Wowhead's gear planner for WoW Forever: ...",
    # 21 Dec 2026): the tooltip ends where one starts
    cut = next((k for k, l in enumerate(tip) if l.startswith(STOP)), None)
    if cut is not None: tip = tip[:cut]
    # 28 Dec 2026: the page puts a rank badge before the tooltip ("Shadow Priest" / "No. 1", or "Is it right for you?" /
    # "Not really"), and on an item with no sell price its comparison panel ("Is it right for you?", "Your BiS list",
    # "Even better", "item value", "+37%") runs on to "How to get it": neither is the item's
    # the badge is "No. N" at line 0 or 1: after a spec ("Shadow Priest") or a count of more specs ("+2"), and over the
    # list it ranks in ("Level 29", "Pre-raid", "Raids · PvP")
    if len(tip) > 1 and tip[0] == 'Is it right for you?': tip = tip[2:]
    else:
        k = next((k for k in (0, 1) if k < len(tip) and BADGE.match(tip[k])), None)
        if k is not None:
            tip = tip[k + 1:]
            if tip and BADGE_FOR.match(tip[0]): tip = tip[1:]
    cut = next((k for k, l in enumerate(tip) if l in PANEL), None)
    if cut is not None: tip = tip[:cut]
    kv = {}
    i = L.index('Item ID')
    for k in ('Item ID', 'Quality', 'Item level', 'Requires level', 'Slot', 'Type', 'Client build'):
        if k in L[i:i + 40]:
            j = L.index(k, i)
            kv[k] = L[j + 1]
    sell = 0
    if 'Sell price' in L:
        j = L.index('Sell price')
        for w in L[j + 1:j + 8]:
            m = re.match(r'^(\d+) (Gold|Silver|Copper)$', w)
            if m: sell += int(m[1]) * {'Gold': 10000, 'Silver': 100, 'Copper': 1}[m[2]]
    st, unparsed = {}, []
    for l in tip:
        got = None
        for rx, fn in LINE:
            m = re.search(rx, l)
            if m: got = fn(m); break
        if got is None and l.startswith('Equip:'):
            for rx, fn in EQUIP:
                m = re.search(rx, l)
                if m: got = fn(m); break
            if not got: unparsed.append(l)
        for k, v in (got or {}).items():
            st[k] = st.get(k, 0) + v
    # "How to get it": the dungeon or raid line says "Level 46–55 · 5 players"; raids say 10/20/40
    how_all = L[L.index('How to get it') + 1:] if 'How to get it' in L else []
    how = how_all[:how_all.index('Keep going')] if 'Keep going' in how_all else how_all[:12]
    stop = STOP
    noise = {'(Wowhead)', '↗', 'Copy the name for the auction house', 'Copied', 'The recipe →'}
    src = []
    # every vendor block, before the 12-line cut (an item sold by two vendors runs past it)
    vall = []
    for l in how_all:
        if l.startswith(stop): break
        if l in noise: continue
        vall.append(l)
    vend = vendors(vall)
    for l in how:
        if l.startswith(stop): break
        if l in noise or re.match(r'^Requires level \d+$', l): continue
        src.append(l)
    size = max([int(m[1]) for l in how for m in [re.search(r'(\d+) players', l)] if m] or [0])
    bind = 1 if 'Binds when picked up' in tip else 2 if 'Binds when equipped' in tip else 3 if 'Binds when used' in tip else 0
    num = lambda s: int(s) if s and s.isdigit() else 0
    return {'id': num(kv.get('Item ID')), 'tip': tip, 'q': QUAL.get(kv.get('Quality'), None),
            'slot': kv.get('Slot'), 'type': kv.get('Type'), 'il': num(kv.get('Item level')),
            'rl': num(kv.get('Requires level')), 'bind': bind, 'sell': sell, 'build': kv.get('Client build'),
            'st': st, 'unparsed': unparsed,
            'setst': {m[2]: g for m in map(SET_RX.match, tip) if m for g in [set_stats(m[2])] if g}, 'size': size, 'how': ' · '.join(src),
            **({'vend': vend} if vend else {})}


out, missing = {}, []
for f in sorted(glob.glob(os.path.join(SRC, '*.html'))):
    iid = int(os.path.basename(f)[:-5])
    r = parse(open(f, errors='replace').read())
    if not r or r['id'] != iid:
        missing.append(iid); continue
    del r['id']
    out[iid] = r
out['_missing'] = missing
json.dump(out, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
un = [l for k, v in out.items() if k != '_missing' for l in v['unparsed']]
print(f'parsed {len(out) - 1}, missing/not-an-item {len(missing)}, equip lines not turned into stats {len(un)}')
# the most common unread lines, so a wording change on endgametools shows in the build log (21 Dec: 705 -> 1616)
from collections import Counter
print('equip lines not turned into stats, most common:', json.dumps(Counter(re.sub(r'\d+(\.\d+)?', 'N', l) for l in un).most_common(40)))
# the vendor prices read, most common names, so a layout change shows here too (28 Dec: "60 Where", "2026 Item ID")
print('vendor prices read, most common names:', json.dumps(Counter(re.sub(r'^[\d,]+ ', '', b['cost']) for k, v in out.items() if k != '_missing' for b in v.get('vend') or [] if b['cost']).most_common(25)))
