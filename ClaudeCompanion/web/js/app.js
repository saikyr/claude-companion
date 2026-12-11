// Claude Companion character page (v2). Reads ClaudeCompanion.lua and shows
// it the way the game does: real icons, quality colours, in-game tooltips.
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const arr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.keys(x).sort((a, b) => a - b).map((k) => x[k]) : []);
  // icon images only (the same files in every client; names from js/icons.js). Game data never comes from Wowhead.
  const ICON_URL = 'https://wow.zamimg.com/images/wow/icons/large/';
  // a quest's Forever page (ForeverChanges); the app's own quest data is QuestieDB Forever (data/gamedata.js)
  const QUEST_PAGE = 'https://foreverchanges.pro/quest/';
  const RULES = window.GAMERULES || {};
  const STANDING = RULES.standing || [];
  const MAX_LEVEL = 60;
  const STANDING_COLOR = ['', '#cc2222', '#ff0000', '#ee6622', '#e6d200', '#33cc33', '#00cc88', '#00ccbb', '#00c8ff'];

  let DB = null, CH = null, ITEMS = {}, SPELLS = {}, ITEM_BY_ID = {};
  const STATE = { tab: 'overview' };

  // ------------------------------------------------------------ formatting
  function iconName(ic) {
    if (ic == null) return 'inv_misc_questionmark';
    if (typeof ic === 'string') {
      if (/^\d+$/.test(ic)) ic = Number(ic);
      else return ic.replace(/\\/g, '/').split('/').pop().replace(/\.blp$/i, '').toLowerCase();
    }
    return (window.CC_ICONS && window.CC_ICONS[ic]) || 'inv_misc_questionmark';
  }
  // one icon square. o: {item, spell, tip, q, count, key, size, cls, dim, mark}
  // mark: the item-advice mark (js/advice.js markOf), a quiet corner sign; docs/ui-language.md
  function icon(ic, o) {
    o = o || {};
    const cls = ['ic', o.size || '', o.q != null ? 'q' + o.q + 'b' : '', o.dim ? 'dim' : '', o.cls || '', o.mark ? o.mark.cls : ''].join(' ').trim();
    let attrs = '';
    if (o.item) attrs = ` data-item="${esc(o.item)}"`;
    else if (o.spell) attrs = ` data-spell="${esc(o.spell)}"${o.rank != null ? ` data-rank="${o.rank}/${o.max}"` : ''}`;
    else if (o.tip) attrs = ` data-tip="${esc(JSON.stringify(o.tip))}"`;
    const cnt = o.count > 1 ? `<b class="cnt">${o.count}</b>` : '';
    const key = o.key ? `<b class="key">${esc(shortKey(o.key))}</b>` : '';
    const badge = o.badge != null ? `<b class="rk">${o.badge}</b>` : '';
    const mk = o.mark ? '<i class="mk"></i>' : '';
    return `<span class="${cls}"${attrs}><img loading="lazy" src="${ICON_URL}${iconName(ic)}.jpg" alt="">${cnt}${key}${badge}${mk}</span>`;
  }
  const emptySlot = (label) => `<span class="ic empty"${label ? ` title="${esc(label)}"` : ''}></span>`;
  function shortKey(k) { return String(k).replace('SHIFT-', 's').replace('CTRL-', 'c').replace('ALT-', 'a').replace('NUMPAD', 'n').replace('BUTTON', 'm').replace('MOUSEWHEEL', 'w'); }
  function money(c, opts) {
    if (c == null) return '<span class="dim">–</span>';
    const short = opts && opts.short;
    const neg = c < 0; c = Math.abs(Math.round(c));
    const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cp = c % 100;
    const parts = [];
    if (g) parts.push(`${g.toLocaleString()}<i class="g"></i>`);
    if (s && !(short && g >= 100)) parts.push(`${s}<i class="s"></i>`);
    if ((cp && !(short && g)) || (!g && !s)) parts.push(`${cp}<i class="c"></i>`);
    return `<span class="money">${neg ? '−' : ''}${parts.join(' ')}</span>`;
  }
  const gph = (c) => money(Math.round(c / 100) * 100, { short: true });
  const fmtTime = (t) => (t ? new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const fmtDay = (t) => (t ? new Date(t * 1000).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '');
  function ago(t) {
    if (!t) return 'never';
    const s = Date.now() / 1000 - t;
    if (s < 90) return 'just now';
    if (s < 5400) return Math.round(s / 60) + ' min ago';
    if (s < 129600) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' days ago';
  }
  function dur(s) { s = Math.max(0, s || 0); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; }
  const item = (key) => ITEMS[key] || null;
  function itemName(key, link) {
    const it = item(key);
    if (it && it.name) return it.name;
    const m = /\[(.+?)\]/.exec(link || (it && it.link) || '');
    return m ? m[1] : '?';
  }
  const idOfKey = (key) => { const m = /^item:(\d+)/.exec(key || ''); return m ? Number(m[1]) : null; };
  function itemIcon(key, o) {
    o = o || {};
    const it = item(key) || {};
    // a key this save's item cache doesn't have (another computer's loot, an item seen at another
    // level): the same item by id from the cache, else the game-data pack
    let ic = o.icon || it.icon, q = it.q;
    if (ic == null) {
      const id = idOfKey(key);
      const mine = id && ITEM_BY_ID[id], g = id && gdItem(id);
      ic = (mine && mine.icon) || (g && g[5]);
      if (q == null) q = mine && mine.q != null ? mine.q : g ? g[1] : undefined;
    }
    return icon(ic, Object.assign({ item: key, q: o.q != null ? o.q : q }, o));
  }
  function itemName$(key, link, q) {
    const it = item(key) || {};
    const qq = q != null ? q : it.q != null ? it.q : 1;
    return `<span class="q${qq}" data-item="${esc(key || '')}">${esc(itemName(key, link))}</span>`;
  }
  const keyOf = (link) => { const m = /\|H(item:[^|]+)\|h/.exec(link || ''); return m ? m[1] : null; };
  const byId = (id) => ITEM_BY_ID[id] || null;

  // ------------------------------------------------------------ game-data pack (data/gamedata.js)
  // Every Forever item, quest, drop source and vendor from ForeverDB, so the page
  // knows about things you haven't seen in game yet. Rebuild with
  // gamedata/build.sh (gamedata/README.md).
  const GD = window.GAMEDATA || null;
  const QCOL = ['9d9d9d', 'ffffff', '1eff00', '0070dd', 'a335ee', 'ff8000'];
  const gdItem = (id) => (GD && GD.items[id]) || null;
  // ------------------------------------------------------------ what an item needs, and where its recipe comes from
  // One model for every page (Gear, Bags, Professions, AH, tooltips). Gates, each shown as "Needs ...":
  //   the reputation the item itself needs (pack req: rep-vendor gear, faction recipes), a reward quest's
  //   reputation, and for a crafted item the profession skill and its recipe's reputation.
  const REP_FLOOR = RULES.repFloor || [];
  const repStanding = (v) => { let st = 1; for (let i = 1; i < REP_FLOOR.length; i++) if (v >= REP_FLOOR[i]) st = i; return st; };
  const myStanding = (faction) => { const r = arr(((CH && CH.snap) || {}).reputation).find((x) => x.name === faction); return r && r.reaction ? r.reaction : null; };
  const mySkill = (prof) => { const r = arr(((CH && CH.snap) || {}).skills).find((x) => x.name === prof); return r ? r.rank : null; };
  // the recipe items that teach a crafted item: [{id, name, skill}]
  const recipesOf = (id) => arr((GD && GD.teach || {})[id]).map(([rid, sk]) => ({ id: rid, name: (gdItem(rid) || [''])[0], skill: sk }));
  // the profession and skill that craft an item: "Requires Tailoring (260)" in its how-to-get line, else the craft row
  function craftSkill(id) {
    const m = /Requires ([A-Z][a-z]+(?: [A-Z][a-z]+)?) \((\d+)\)/.exec(((GD && GD.how) || {})[id] || '');
    if (m) return { prof: m[1], skill: Number(m[2]) };
    const r = arr((GD && GD.src[id]) || []).find((x) => x[0] === 'craft');
    const mm = r && /^([A-Za-z ]+?)(?: (\d+))?$/.exec(r[1] || '');
    return mm ? { prof: mm[1], skill: Number(mm[2] || 0) } : null;
  }
  // the vendor rows on your side (or that serve both): [npc, zone, x, y, price, seenOnForever, title, side, cost, rep]
  const mySide = () => ((((CH && CH.snap) || {}).character || {}).faction === 'Horde' ? 'H' : 'A');
  // a currency the pack couldn't name ("100 currency #3469") gets the game's own name from any character's saved
  // currency list (#196: Tarnished Undermine Real, Pix Xizzix's currency)
  function currencyName(n) {
    for (const { c } of CHARS) {
      const r = arr((c.snap || {}).currencies).find((x) => x && Number(x.currencyID) === n && x.name && !x.isHeader);
      if (r) return r.name;
    }
    return null;
  }
  const named = (v) => (typeof v[8] === 'string' && /currency #\d+/.test(v[8])
    ? Object.assign(v.slice(), { 8: v[8].replace(/currency #(\d+)/g, (m, n) => currencyName(Number(n)) || m) }) : v);
  const vendRows = (id) => arr((GD && GD.vend[id]) || []).filter((v) => !v[7] || v[7] === 'AH' || v[7] === mySide()).map(named);
  // where to buy it on your side, when a vendor Forever players saw sells it: "Buy: Deliana, Dun Morogh, 5g" (#157)
  function buyLine(id) {
    const v = vendRows(id).filter((r) => r[5]).sort((a, b) => (a[8] ? 1 : 0) - (b[8] ? 1 : 0) || (a[4] || 0) - (b[4] || 0))[0];
    if (!v) return null;
    return `Buy: ${v[0]}${v[1] ? ', ' + v[1] : ''}${v[8] ? ', ' + v[8] : v[4] > 0 ? ', ' + coinText(v[4]) : ', price not known'}`;
  }
  // the easiest quest that gives an item (#160: the four Superior Armaments of Battle quests each give Band of Piety,
  // from Friendly up): no reputation asked first, then the lowest standing. { id, q, standing (null = none), cost
  // (the objective's "For 30 Insignias of the Dawn and 30 Insignias of the Crusade"), any (the reward is one of
  // several items the pack can't tell apart as fixed or chosen), count (how many quests give it) } or null
  function questRoute(id) {
    const qs = [...new Set(arr((GD && GD.src[id]) || []).filter((r) => r[0] === 'quest').map((r) => r[2]))]
      .map((qid) => ({ id: qid, q: (GD.quests || {})[qid] })).filter((x) => x.q);
    if (!qs.length) return null;
    qs.forEach((x) => { const rr = arr(x.q.repReq)[0]; x.faction = rr ? rr[0] : null; x.standing = rr ? repStanding(rr[1]) : null; });
    const best = qs.reduce((a, b) => ((b.standing || 0) < (a.standing || 0) ? b : a));
    const m = /^For (.+?) you may\b/.exec(arr(best.q.obj)[0] || '');
    return { ...best, cost: m ? m[1] : null, any: !arr(best.q.reward).length && !arr(best.q.choice).length && arr(best.q.rewardAny).some(([i]) => i === id), count: qs.length };
  }
  // "Quest: Superior Armaments of Battle - Friend of the Dawn, Quartermaster Miranda Breechlock, Eastern Plaguelands,
  // for 30 Insignias of the Dawn and 30 Insignias of the Crusade, one of 6 items (3 more quests give it)"
  function questLine(id) {
    const r = questRoute(id);
    if (!r) return null;
    const giver = arr(r.q.from)[0], n = arr(r.q.rewardAny).length;
    return `Quest: ${r.q.t}${giver ? ', ' + giver[1] + (giver[2] ? ', ' + giver[2] : '') : r.q.cat ? ', ' + r.q.cat : ''}${r.cost ? ', for ' + r.cost : ''}${r.any ? `, one of ${n} items` : ''}${r.count > 1 ? ` (${r.count - 1} more quest${r.count > 2 ? 's' : ''} give it)` : ''}`;
  }
  function itemGates(id) {
    const out = [];
    // one gate per faction, the highest standing any source asks (the pack can say Revered where the tooltip says Exalted, #110)
    const rep = (faction, standing, via) => {
      if (!faction) return;
      const had = out.find((x) => x.kind === 'rep' && x.faction === faction);
      if (had) { if (standing > had.standing) { had.standing = standing; had.via = via; } return; }
      out.push({ kind: 'rep', faction, standing, via, have: myStanding(faction) });
    };
    const own = (GD && GD.req || {})[id];
    if (own) rep(own[0], own[1], '');
    // the reputation a vendor on your side asks (pack vend row [9], #151: Alynsia asks Azeroth Commerce Authority
    // Honored, Beneris the Horde's own faction): only when every vendor on your side seen on Forever asks one (one
    // that asks none is the way round it), then the easiest
    const mine = vendRows(id).filter((v) => v[5]);
    if (mine.length && mine.every((v) => v[9])) { const v = mine.reduce((a, b) => (b[9][1] < a[9][1] ? b : a)); rep(v[9][0], v[9][1], 'buying it from ' + v[0]); }
    const g = gdItem(id);
    arr(g && g[10]).forEach((l) => { const m = /^Requires (.+) - (Friendly|Honored|Revered|Exalted)$/.exec(l); if (m) rep(m[1], STANDING.indexOf(m[2]), ''); });
    // a reward quest's reputation: any one quest that gives it will do, so the easiest one (#160), and none when one asks none
    const qr = questRoute(id);
    if (qr && qr.standing) rep(qr.faction, qr.standing, 'quest ' + qr.q.t);
    const cs = craftSkill(id);
    if (cs && cs.skill) out.push({ kind: 'skill', prof: cs.prof, skill: cs.skill, via: '', craft: true, have: mySkill(cs.prof) });
    recipesOf(id).forEach((rc) => { const rq = (GD.req || {})[rc.id]; if (rq) rep(rq[0], rq[1], rc.name); });
    out.forEach((x) => { x.met = x.have != null && (x.kind === 'rep' ? x.have >= x.standing : x.have >= x.skill); x.text = gateText(x); x.short = x.text.replace(/^Needs /, ''); });
    return out;
  }
  function gateText(x) {
    const what = x.kind === 'rep' ? `${STANDING[x.standing]} with ${x.faction}` : `${x.prof} ${x.skill} to craft it`;
    const have = x.have == null ? '' : x.kind === 'rep' ? ` (you: ${STANDING[x.have] || 'none'})` : ` (you: ${x.have})`;
    return `Needs ${what}${x.via ? ' for ' + x.via : ''}${x.met ? '' : have || ' (you: none)'}`;
  }
  // where one item comes from, in a few words: vendor, else the first source row
  function whereShort(id) {
    const v = arr((GD && GD.vend[id]) || []).map(named)[0];
    if (v) return `sold by ${v[0]}${v[1] ? ', ' + v[1] : ''}${v[8] ? ' for ' + v[8] : ''}`;
    const r = arr((GD && GD.src[id]) || [])[0];
    if (!r) return 'no known source';
    return r[0] === 'world' ? r[1] : r[0] === 'quest' ? 'quest reward: ' + questName(r[2]) : `${{ drop: 'drops from', object: 'found in', container: 'inside', craft: 'crafted' }[r[0]] || ''} ${r[1]}${typeof r[7] === 'string' && r[7] ? ', ' + r[7] : ''}`.trim();
  }
  // the recipe line of a crafted item: "Recipe: Plans: Dark Iron Reaver (skill 300), sold by Lokhtos Darkbargainer, Blackrock Depths"
  function recipeLine(id) {
    const rs = recipesOf(id);
    if (rs.length) return 'Recipe: ' + rs.slice(0, 2).map((r) => `${r.name}${r.skill ? ' (skill ' + r.skill + ')' : ''}, ${whereShort(r.id)}`).join('; ');
    const cs = craftSkill(id);
    return cs ? `Recipe: from a ${cs.prof} trainer` : null;
  }
  // every profession recipe's tools and place, learned or not (#145): pack recipes[spell] = [name, profession,
  // [tool item ids], place, [recipe items that teach it], [items it makes]] (VMaNGOS, Classic 1.12). For a recipe you
  // know, the game's own answer (Professions.lua, recipes[].tools) wins. Forever's own new recipes have no row.
  let RECIPE_IX = null;
  function recipeIx() {
    if (RECIPE_IX && RECIPE_IX.gd === GD) return RECIPE_IX;
    RECIPE_IX = { gd: GD, made: {}, teach: {}, tool: {} };
    const add = (m, id, sp) => { (m[id] = m[id] || []).push(sp); };
    for (const [k, r] of Object.entries((GD && GD.recipes) || {})) {
      const sp = Number(k);
      arr(r[5]).forEach((id) => add(RECIPE_IX.made, id, sp)); arr(r[4]).forEach((id) => add(RECIPE_IX.teach, id, sp)); arr(r[2]).forEach((id) => add(RECIPE_IX.tool, id, sp));
    }
    return RECIPE_IX;
  }
  const knownRecipe = (sp) => { for (const p of Object.values((CH && CH.professions) || {})) { const r = arr(p.recipes).find((x) => x.id === sp); if (r) return r; } return null; };
  // what one recipe needs, in words: { text: 'Runed Arcanite Rod', game: true when the game said so } or null (no data)
  function recipeNeeds(sp) {
    const mine = knownRecipe(sp);
    if (mine && Array.isArray(mine.tools)) return { text: mine.tools.map((t) => t.name).join(', '), game: true };
    if (mine && mine.noTools) return { text: '', game: true };
    const r = ((GD && GD.recipes) || {})[sp];
    if (!r) return null;
    // "Blacksmith Hammer at The Black Anvil", "a Moonwell", "Runed Arcanite Rod"
    const tools = arr(r[2]).map((t) => anyItemName(t)).join(' and ');
    const place = r[3] ? (/^The /.test(r[3]) ? r[3] : (/^[AEIOU]/.test(r[3]) ? 'an ' : 'a ') + r[3]) : '';
    return { text: tools && place ? tools + ' at ' + place : tools || place, game: false };
  }
  function recipeToolLines(id) {
    if (!GD || !GD.recipes) return [];
    const ix = recipeIx(), out = [];
    const say = (sp) => { const n = recipeNeeds(sp); return n ? (n.text ? 'needs ' + n.text : 'needs no tools') + (n.game ? '' : ' (Classic data)') : null; };
    const made = arr(ix.made[id]).map(say).filter(Boolean);
    if (made.length) out.push({ l: 'To craft it: ' + [...new Set(made)].join('; '), lc: '9ad0ff' });
    arr(ix.teach[id]).forEach((sp) => { const w = say(sp); if (w) out.push({ l: `Teaches ${GD.recipes[sp][0]}: ${w}`, lc: '9ad0ff' }); });
    const tool = arr(ix.tool[id]);
    if (tool.length) {
      const profs = [...new Set(tool.map((sp) => GD.recipes[sp][1]))];
      out.push({ l: `Tool for ${tool.length} ${profs.length === 1 ? profs[0] + ' ' : ''}recipe${tool.length === 1 ? '' : 's'} (Classic data)`, lc: '8a8f98' });
    }
    return out;
  }
  function gdSourceLines(id, max, skipQuests) {
    const all = (GD && GD.src[id]) || [];
    const out = [];
    const qs = all.filter((r) => r[0] === 'quest');
    if (qs.length && !skipQuests) out.push({ l: 'Quest reward: ' + [...new Set(qs.map((r) => questName(r[2])))].slice(0, 2).join(', '), lc: '9ad0ff' });
    if (all.some((r) => r[0] === 'craft')) { const cs = craftSkill(id), rl = recipeLine(id); out.push({ l: `Crafted${cs ? ' (' + cs.prof + ')' : ''}${rl ? ' · ' + rl : ''}`, lc: '9ad0ff' }); }
    out.push(...recipeToolLines(id));
    const rows = all.filter((r) => r[0] !== 'quest' && r[0] !== 'craft');
    const fv = rows.filter((r) => r[10] === 'f'), cl = rows.filter((r) => r[10] === 'c');
    const kindWord = { drop: 'drops from', object: 'found in', container: 'inside', quest: 'reward from', craft: 'crafted', vendor: 'sold by', world: '' };
    const fmt = (r) => r[0] === 'world' ? r[1] : r[0] === 'quest' ? questName(r[2]) : `${r[1]}${r[6] ? ' (boss)' : ''}${typeof r[7] === 'string' && r[7] ? ' in ' + r[7] : ''}`;
    // a % is only called a Forever rate when ForeverDB checked it against Forever kills
    const rate = (r) => r[3] == null ? '' : r[11] === 'm' ? ` ${r[3]}% (ForeverDB, checked on ${r[12]} Forever kills)` : ` ${r[3]}% (Classic rate)`;
    if (fv.length) out.push({ l: 'Seen on Forever: ' + fv.slice(0, max || 3).map((r) => `${kindWord[r[0]] != null ? kindWord[r[0]] + ' ' : ''}${fmt(r)}${rate(r)}${r[4] ? ' · seen ×' + r[4] : ''}`.trim()).join(', '), lc: '9ad0ff' });
    if (cl.length) out.push({ l: 'Classic data only: ' + cl.slice(0, max || 3).map((r) => `${fmt(r)}${rate(r)}`).join(', '), lc: '8a8f98' });
    const v = arr((GD && GD.vend[id]) || []).map(named);
    if (v.length) out.push({ l: 'Vendor: ' + v.slice(0, 2).map((x) => `${x[0]}${x[1] ? ' (' + x[1] + ')' : ''}${x[8] ? ' for ' + x[8] : ''}${x[5] ? '' : ' (Classic list)'}`).join(', '), lc: '9ad0ff' });
    // what it needs that its own tooltip doesn't say (the item's own reputation line is in the tooltip already):
    // red when you don't have it yet, quiet when you do
    itemGates(id).filter((x) => x.via || x.kind === 'skill').forEach((x) => out.push({ l: x.text, lc: x.met ? '8a8f98' : 'ff6060' }));
    return out;
  }
  function gdTip(id) {
    const g = gdItem(id);
    if (!g) return [{ l: '#' + id }];
    const lines = [{ l: g[0], lc: QCOL[g[1]] || 'ffffff' }];
    if (g[11] === 'e') {
      // the Forever client's own tooltip text, from endgametools
      arr(g[10]).forEach((l) => lines.push({ l, lc: /^(Equip|Use|Chance on hit):/.test(l) ? '1eff00' : /^Item level/.test(l) ? 'ffd100' : 'ffffff' }));
    } else {
      if (g[7] === 1) lines.push({ l: 'Binds when picked up' }); else if (g[7] === 2) lines.push({ l: 'Binds when equipped' });
      arr(g[8]).forEach(([k, v]) => lines.push({ l: `+${v} ${(GD.stat || {})[k] || 'stat ' + k}`, lc: k > 7 && k < 100 ? '1eff00' : 'ffffff' }));
      if (g[3]) lines.push({ l: 'Requires Level ' + g[3] });
      if (g[2]) lines.push({ l: 'Item level ' + g[2], lc: 'ffd100' });
      if (g[11] === 'f') lines.push({ l: 'Stats from ForeverDB (no endgametools page for this item)', lc: '8a8f98' });
    }
    return lines.concat(gdSourceLines(id));
  }
  // icon for any item id: your saved copy if you've seen it, else the pack
  // item id from a name, for old records saved without one (first exact match in the pack)
  let NAME_ID = null;
  const idByName = (name) => {
    if (!name || !GD) return null;
    if (!NAME_ID) { NAME_ID = {}; for (const [k, g] of Object.entries(GD.items)) if (!(g[0] in NAME_ID)) NAME_ID[g[0]] = Number(k); }
    return NAME_ID[name] || null;
  };
  // name for any item id: your saved copy if you've seen it, else the pack
  const anyItemName = (id, fallback) => { const mine = ITEM_BY_ID[id]; const g = gdItem(id); return (mine && mine.name) || (g && g[0]) || fallback || '#' + id; };
  function anyItemIcon(id, o) {
    o = o || {};
    const mine = ITEM_BY_ID[id];
    if (mine) return itemIcon(mine.key, o);
    const g = gdItem(id);
    return icon(g ? g[5] : null, Object.assign({ q: g ? g[1] : 1, tip: gdTip(id) }, o));
  }

  // ------------------------------------------------------------ one item, drawn the same on every page
  // Icon and name in the item's quality colour, both with its tooltip (your copy when you have one,
  // else the pack's). id: item id; o: {key: your copy's item key, name, q, count, size}
  function ownKey(id, o) { if (o && o.key && item(o.key)) return o.key; const mine = ITEM_BY_ID[id]; return mine ? mine.key : null; }
  function itemLink(id, o) {
    o = o || {};
    const key = ownKey(id, o), mine = key && item(key), g = gdItem(id);
    const q = o.q != null ? o.q : mine && mine.q != null ? mine.q : g ? g[1] : 1;
    const name = o.name || (mine && mine.name) || (g && g[0]) || '#' + id;
    const attr = key ? ` data-item="${esc(key)}"` : g ? ` data-tip="${esc(JSON.stringify(gdTip(id)))}"` : '';
    return `<span class="q${q}"${attr}>${esc(name)}</span>`;
  }
  function itemIconOf(id, o) {
    o = o || {};
    const key = ownKey(id, o), io = { size: o.size || 'sm', count: o.count };
    if (o.q != null) io.q = o.q;
    return key ? itemIcon(key, io) : anyItemIcon(id, io);
  }
  // the item cell of a table row (.tr) or list row: icon, name and badges, then sub lines and a Needs line.
  // o.sub: text (escaped here) or an array of texts; o.subHtml: markup; o.tags: markup after the name; o.need: text
  function itemCell(id, o) {
    o = o || {};
    const subs = [].concat(o.sub == null ? [] : o.sub).filter((x) => x != null && x !== '').map((x) => `<div class="sub">${esc(x)}</div>`).join('')
      + (o.subHtml ? `<div class="sub">${o.subHtml}</div>` : '');
    return `<div class="c-main">${itemIconOf(id, o)}<div class="grow"><div class="nm">${itemLink(id, o)}${o.tags || ''}</div>${subs}${o.need ? `<div class="sub need">${esc(o.need)}</div>` : ''}</div></div>`;
  }
  // a small icon then the name, inside a line of text
  const itemInline = (id, o) => `<span class="iteminl">${itemIconOf(id, Object.assign({ size: 'xs' }, o))}${itemLink(id, o)}</span>`;

  // ------------------------------------------------------------ the app's own icons (tabs, kinds of step and card)
  // One map, every name checked against the Classic client's icon set (test/web/icons.test.js):
  // no icon from a later expansion, none that belongs to one class or race.
  const UI_ICON = {
    overview: 'inv_misc_book_09', claude: 'inv_scroll_03', character: 'inv_chest_cloth_17', gear: 'inv_helmet_06',
    weights: 'inv_misc_note_02', bags: 'inv_misc_bag_08', talents: 'inv_misc_book_06', rep: 'inv_banner_02',
    quests: 'inv_misc_note_01', grinds: 'inv_misc_coin_02', runs: 'inv_misc_bone_humanskull_01', journal: 'inv_misc_book_11',
    professions: 'trade_blacksmithing', auction: 'inv_misc_coin_01', system: 'inv_misc_gear_01',
    // kinds of next step and of From Claude card
    dungeon: 'inv_misc_bone_humanskull_01', quest: 'inv_misc_note_01', zone: 'inv_misc_map_01', unlock: 'inv_misc_key_04',
    prof: 'trade_blacksmithing', farm: 'inv_misc_coin_02', flip: 'inv_misc_coin_01', craft: 'trade_blacksmithing',
    route: 'inv_misc_map_01', note: 'inv_scroll_03', cooldown: 'spell_holy_magicalsentry',
  };
  // each profession's own icon (the game's)
  const PROF_ICON = { Tailoring: 'trade_tailoring', Enchanting: 'trade_engraving', Cooking: 'inv_misc_food_15', Alchemy: 'trade_alchemy', Blacksmithing: 'trade_blacksmithing',
    Engineering: 'trade_engineering', Leatherworking: 'trade_leatherworking', 'First Aid': 'spell_holy_sealofsacrifice', Mining: 'trade_mining', Herbalism: 'trade_herbalism',
    Skinning: 'inv_misc_pelt_wolf_01', Fishing: 'trade_fishing' };
  // Talents & Bars: your class's own icon when the save says your class
  const CLASS_ICON = { WARRIOR: 'ability_warrior_battleshout', PALADIN: 'spell_holy_sealofmight', HUNTER: 'ability_hunter_aimedshot', ROGUE: 'ability_backstab',
    PRIEST: 'spell_holy_holybolt', SHAMAN: 'spell_nature_bloodlust', MAGE: 'spell_frost_frostbolt02', WARLOCK: 'spell_shadow_shadowbolt', DRUID: 'ability_druid_catform' };
  const ALLIANCE = /^(Human|Dwarf|Night ?Elf|Gnome|High ?Elf)$/i, HORDE = /^(Orc|Undead|Scourge|Tauren|Troll|Goblin)$/i;
  function uiIcon(k) {
    const c = ((CH && CH.snap) || {}).character || {};
    if (k === 'talents' && c.class) { const ic = CLASS_ICON[String(c.classFile || c.class).toUpperCase().replace(/ /g, '')]; if (ic) return ic; }
    if (k === 'rep' && c.race) { if (HORDE.test(c.race)) return 'inv_bannerpvp_01'; if (ALLIANCE.test(c.race)) return 'inv_bannerpvp_02'; }
    return UI_ICON[k] || 'inv_misc_questionmark';
  }

  // AH price for an item id: the newest full-scan reading if there is one,
  // otherwise the newest price you saw while browsing.
  function priceOf(id) {
    const p = ((CH && CH.ah) || {}).prices || {};
    const rec = p[String(id)];
    if (!rec) return null;
    const obs = arr(rec.obs);
    // a full scan newer than the item's own newest reading didn't list it (another character's scan of the same AH
    // only notes "none listed" for what its own previous scan had): none listed now
    const ls = ((CH && CH.ah) || {}).lastScan;
    for (let i = obs.length - 1; i >= 0; i--) {
      const o = obs[i];
      if (o.src !== 'scan') continue;
      if (ls && ls.t && (o.t || 0) < ls.t - 600) return { none: true, t: ls.t, src: 'scan' };
      return o.qty ? { min: o.min, med: o.med || o.min, qty: o.qty, t: o.t, src: 'scan' } : { none: true, t: o.t, src: 'scan' };
    }
    const o = obs[obs.length - 1];
    return o && o.min ? { min: o.min, med: o.min, qty: o.qty, t: o.t, src: o.src } : null;
  }
  // the price to plan with: median of a scan (what it really sells for), else lowest seen
  // plan with the newest scan; if it found none listed, with the newest price seen that has one. The addon's
  // grind loot value uses the same rule (Journal.lua ns.PlanPrice, kept the same; #9)
  const planPrice = (id) => {
    const p = priceOf(id);
    if (p && !p.none) return p.med || p.min;
    const obs = arr(((((CH && CH.ah) || {}).prices || {})[String(id)] || {}).obs);
    for (let i = obs.length - 1; i >= 0; i--) if (obs[i].min) return obs[i].med || obs[i].min;
    return null;
  };
  // pack titles come from QuestieDB; the game's own name fills any gap
  const questName = (id) => {
    const t = GD && GD.quests[id] && GD.quests[id].t;
    if (t && !/^Quest #/.test(t)) return t;
    const logQ = CH && arr((CH.snap || {}).quests).find((q) => q.id == id);
    return (logQ && logQ.title) || t || '#' + id;
  };
  // where a quest ends, from the pack: 'Name, Place x, y'
  const gdWho = (w) => w ? `${w[1]}${w[2] ? ', ' + w[2] : ''}${w[3] != null ? ' ' + w[3] + ', ' + w[4] : ''}` : '';
  // a kill the addon couldn't name ("npc 9019": the mob was never targeted or moused over) named from the pack (QuestieDB)
  const killName = (n) => { const m = /^npc (\d+)$/.exec(n || ''); const g = m && GD && (GD.npcs || {})[m[1]]; return g ? g[0] : n; };
  // where an item comes from: the pack (QuestieDB sources, ForeverDB drop sightings and rates)
  const allSourceLines = (it) => (it && it.id && GD ? gdSourceLines(it.id, 3) : []);

  // ------------------------------------------------------------ tooltip
  const tip = document.createElement('div');
  tip.id = 'tip';
  document.body.appendChild(tip);
  // game colour codes inside tooltip text (|cffRRGGBB ... |r) become coloured text
  const wowText = (t) => esc(t).replace(/\|c[0-9a-f]{2}([0-9a-f]{6})([\s\S]*?)(\|r|$)/gi, '<span style="color:#$1">$2</span>').replace(/\|r/g, '');
  // the game's quality colours (dark on our panel) become the page's quality classes, so a tooltip title
  // matches the item's name everywhere else (#23)
  const QUALITY_HEX = { '9d9d9d': 0, 'ffffff': 1, '1eff00': 2, '0070dd': 3, 'a335ee': 4, 'ff8000': 5, 'e6cc80': 6 };
  const colourAttr = (hex) => { const q = QUALITY_HEX[String(hex || '').toLowerCase()]; return q != null && q >= 2 ? `class="q${q}"` : `style="color:#${hex || 'ffffff'}"`; };
  const lineHTML = (ln) => `<div class="l"><span ${colourAttr(ln.lc)}>${wowText(ln.l || '')}</span>${ln.r ? `<span class="r" style="color:#${ln.rc || 'ffffff'}">${wowText(ln.r)}</span>` : ''}</div>`;
  function itemTip(key) {
    // a key the item cache doesn't have: the same item by id, else the pack's tooltip
    const id = idOfKey(key);
    const it = item(key) || (id && ITEM_BY_ID[id]);
    if (!it) return id && gdItem(id) ? arr(gdTip(id)).map(lineHTML).join('') : null;
    let h;
    if (it.tip && arr(it.tip).length) h = arr(it.tip).map(lineHTML).join('');
    else {
      h = `<div class="l q${it.q != null ? it.q : 1}">${esc(it.name || '?')}</div>`;
      if (it.sub) h += `<div class="l">${esc(it.sub)}</div>`;
      if (it.req) h += `<div class="l">Requires Level ${it.req}</div>`;
    }
    const extra = [];
    const pr = it.id && priceOf(it.id);
    if (pr && pr.none) extra.push(`<div class="l tipx">Auction House: none listed <span class="dim">(${ago(pr.t)})</span></div>`);
    else if (pr) extra.push(`<div class="l tipx">Auction House: ${money(pr.min)}${pr.med && pr.med !== pr.min ? ` · median ${money(pr.med)}` : ''} <span class="dim">${pr.qty ? pr.qty + ' up · ' : ''}${ago(pr.t)}</span></div>`);
    if (it.sell && !/No sell price/.test(h)) extra.push(`<div class="l tipx">Vendor: ${money(it.sell)}</div>`);
    allSourceLines(it).forEach((ln) => extra.push(lineHTML(ln)));
    if (extra.length) h += '<div class="tipsep"></div>' + extra.join('');
    // what the app advises for this item (js/advice.js)
    if (window.CC && CC.advice) { try { h += CC.advice.tipHTML(key); } catch (e) { console.warn('advice', e); } }
    return h;
  }
  function spellTip(id, rank) {
    const sp = SPELLS[id];
    if (!sp) return null;
    let lines = arr(sp.tip);
    if (!lines.length) lines = [{ l: sp.name || 'Spell ' + id }];
    let h = lines.map(lineHTML).join('');
    if (rank) h = lineHTML(lines[0]) + `<div class="l" style="color:#ffd100">Rank ${esc(rank)}</div>` + lines.slice(1).map(lineHTML).join('');
    return h;
  }
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-item],[data-spell],[data-tip]');
    let html = null;
    if (el) {
      if (el.dataset.item) html = itemTip(el.dataset.item);
      else if (el.dataset.spell) html = spellTip(el.dataset.spell, el.dataset.rank);
      else { try { html = arr(JSON.parse(el.dataset.tip)).map(lineHTML).join(''); } catch (_) {} }
    }
    const rr = el && !el.closest('.c-reag') && el.closest('[data-reagents]');
    if (html && rr) { try { html += '<div class="tipsep"></div>' + arr(JSON.parse(rr.dataset.reagents)).map(lineHTML).join(''); } catch (_) {} }
    if (!html) { tip.style.display = 'none'; return; }
    tip.innerHTML = html;
    tip.style.display = 'block';
  });
  document.addEventListener('mousemove', (e) => {
    if (tip.style.display !== 'block') return;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + 18, y = e.clientY + 16;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14;
    if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });

  // ------------------------------------------------------------ tabs
  const TABS = [
    ['overview', 'Overview'], ['character', 'Character'], ['bags', 'Bags & Bank'], ['talents', 'Talents & Bars'], ['grinds', 'Grinds'],
    ['runs', 'Dungeons'], ['quests', 'Quests'], ['professions', 'Professions'], ['rep', 'Reputation'], ['auction', 'Auction House'],
    ['journal', 'Journal'], ['system', 'System'], ['gear', 'Gear'], ['claude', 'From Claude'], ['weights', 'Stat weights'],
  ];
  // sidebar groups (layout only)
  const NAV_GROUPS = [
    [null, ['overview', 'claude']],
    ['Character', ['character', 'gear', 'weights', 'bags', 'talents', 'rep']],
    ['Activity', ['quests', 'grinds', 'runs', 'journal']],
    ['Gold', ['professions', 'auction']],
  ];
  // How fresh each kind of saved data is. Things the game only shows while
  // a window is open (bank, professions, flight map, AH, other spec) can
  // fall behind; each is marked so nothing out of date passes as current.
  const HOUR = 3600;
  // the skill lines that are professions (Classic Era has no Jewelcrafting or Inscription)
  const PROFESSION = /^(Alchemy|Blacksmithing|Enchanting|Engineering|Herbalism|Leatherworking|Mining|Skinning|Tailoring|Cooking|First Aid|Fishing)$/;
  const GATHERING = /^(Herbalism|Mining|Skinning|Fishing)$/;   // no recipe window to save
  const skillMax = (s) => s.maxRank || s.max || 0;   // C_SkillInfo says maxRank, the older API max
  function freshness() {
    const now = Date.now() / 1000;
    const out = [];
    const add = (key, label, t, how, tab, staleAfter) => {
      const age = t ? now - t : null;
      const st = !t ? 'never' : age > (staleAfter || 24 * HOUR) ? 'old' : 'ok';
      out.push({ key, label, t, how, tab, st });
    };
    const s = CH.snap || {};
    add('snap', 'Character, bags, gear, quests', s.taken, 'Sync in game', 'character', 6 * HOUR);
    add('bank', 'Bank', (CH.bank || {}).taken, 'Open your bank, then Sync', 'bags', 3 * 24 * HOUR);
    const profs = Object.values(CH.professions || {}).filter((p) => p.name);
    const skills = arr(s.skills).filter((x) => PROFESSION.test(x.name));
    skills.filter((x, i) => !GATHERING.test(x.name) && skills.findIndex((y) => y.name === x.name) === i).forEach((sk) => {
      const p = profs.find((q) => q.name === sk.name);
      add('prof:' + sk.name, sk.name + ' recipes', p && p.taken, `Open ${sk.name} in game, then Sync`, 'professions', 14 * 24 * HOUR);
    });
    const specs = CH.specs || {};
    [1, 2].forEach((g) => {
      const sp = specs[g] || specs[String(g)];
      add('spec' + g, `Spec ${g} talents and bars`, sp && (sp.barsTaken || sp.talentsTaken), `Switch to spec ${g} in game, then Sync`, 'talents', 14 * 24 * HOUR);
    });
    const taxi = Object.values(CH.taxi || {});
    add('taxi', 'Flight paths', taxi.length ? Math.max(...taxi.map((t) => t.last || 0)) : null, 'Talk to a flight master, then Sync', 'character', 30 * 24 * HOUR);
    add('ah', 'AH prices (full scan)', ((CH.ah || {}).lastScan || {}).t, 'Open the AH, press Claude scan, then Sync', 'auction', 2 * 24 * HOUR);
    add('mail', 'Mailbox', (CH.mail || {}).taken, 'Open a mailbox, then Sync', 'bags', 3 * 24 * HOUR);
    // the game-data pack (drops, quests, items): rebuilt every week and shipped with the app (#20)
    add('pack', 'Game data (drops, quests, items)', GD && GD.built, 'Rebuilt every Monday; the app updates itself', 'system', 14 * 24 * HOUR);
    return out;
  }
  // Sidebar: how fresh this is. WoW writes the addon's data to disk only on /reload and
  // logout, so while you play the app shows your last save; the addon keeps every change meanwhile
  // (a spec swap, new gear, kills) and it all appears at the next save.
  function saveStatus(s) {
    const saved = s.taken ? ago(s.taken) : 'never';
    const why = 'WoW writes addon data only when you /reload and when you log out. '
      + 'Nothing is lost meanwhile: the addon keeps every change and it all shows at the next save.';
    let dot, text, tip;
    if (!STATE.live) { dot = 'never'; text = `App offline · saved ${saved}`; tip = 'The app can\'t reach its local server; this is the last copy it read.'; }
    else if (STATE.game) { dot = 'old'; text = `In game · last saved ${saved}`; tip = why; }
    else { dot = 'ok'; text = `Saved in game ${saved}`; tip = (STATE.game === false ? 'The game is closed, so this is everything. ' : '') + why; }
    return `<div class="sync on" title="${esc(tip + ' (' + fmtTime(s.taken) + ')')}"><span class="dot ${dot}"></span>${text}</div>`;
  }
  const FRESH_LABEL = { ok: 'up to date', old: 'out of date', never: 'never synced' };
  // small "saved 3 h ago" pill for a section heading
  function savedPill(t, staleAfter) {
    if (!t) return '<span class="pill never">never synced</span>';
    const old = Date.now() / 1000 - t > (staleAfter || 24 * HOUR);
    return `<span class="pill ${old ? 'old' : 'ok'}" title="${esc(fmtTime(t))}">${old ? 'out of date · ' : ''}saved ${ago(t)}</span>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) { STATE.tab = b.dataset.tab; history.replaceState(null, '', '#' + STATE.tab); render(); window.scrollTo(0, 0); return; }
    const f = e.target.closest('[data-filter]');
    if (f) { STATE.jf = f.dataset.filter === STATE.jf ? null : f.dataset.filter; render(); return; }
    const pf = e.target.closest('[data-prof]');
    if (pf) { STATE.prof = pf.dataset.prof; render(); return; }
    const rf = e.target.closest('[data-recf]');
    if (rf) { STATE.recF = rf.dataset.recf; render(); return; }
    const rs = e.target.closest('[data-recsort]');
    if (rs) { STATE.recSort = rs.dataset.recsort; render(); return; }
    const as = e.target.closest('[data-ahsec]');
    if (as) { STATE.ahSec = as.dataset.ahsec; render(); return; }
    const fu = e.target.closest('[data-flipused]');
    if (fu) {
      const set = usedSet();
      if (fu.dataset.flipused) set.add(fu.dataset.flipused); else set.clear();
      localStorage.setItem(usedKey(), JSON.stringify([...set])); render(); return;
    }
    const pb = e.target.closest('[data-paper]');
    if (pb) {
      const [t, id, rule, price] = pb.dataset.paper.split('|');
      const list = tradeGet('paper', []), at = list.findIndex((x) => x.t === +t && x.id === +id && x.rule === rule);
      if (at >= 0) list.splice(at, 1); else list.push({ t: +t, id: +id, rule, price: +price });
      tradeSet('paper', list); render(); return;
    }
    const sp = e.target.closest('[data-spec]');
    if (sp) { STATE.spec = Number(sp.dataset.spec); render(); }
  });
  document.addEventListener('change', (e) => {
    const r = e.target.closest && e.target.closest('[data-traderule]');
    if (r) { const rules = tradeGet('rules', {}), v = Number(r.value); if (v > 0) rules[r.dataset.traderule] = v; else delete rules[r.dataset.traderule]; tradeSet('rules', rules); render(); return; }
    const fp = e.target.closest && e.target.closest('[data-flipplan]');
    if (fp) { const plans = tradeGet('plans', {}), g = Number(fp.value); if (g > 0) plans[fp.dataset.flipplan] = Math.round(g * 10000); else delete plans[fp.dataset.flipplan]; tradeSet('plans', plans); render(); }
  });

  const V = {};

  // ------------------------------------------------------------ overview
  V.overview = function () {
    const s = CH.snap || {}, c = s.character || {};
    const bags = arr(s.bags);
    const used = bags.reduce((a, b) => a + (b.used || 0), 0), total = bags.reduce((a, b) => a + (b.slots || 0), 0);
    const last = arr(CH.grinds).slice(-1)[0];
    const lg = last && trackerStats(last);
    let h = `<div class="cards">
      <div class="card"><span class="k">Gold</span><span class="v">${money(c.money, { short: true })}</span></div>
      ${c.level >= MAX_LEVEL || !c.xpMax ? `<div class="card"><span class="k">Level ${c.level || '?'}</span><span class="v">${c.level >= MAX_LEVEL ? 'Max level' : '–'}</span></div>`
        : `<div class="card"><span class="k">Level ${c.level}</span><span class="v">${Math.floor((100 * (c.xp || 0)) / c.xpMax)}%</span><span class="sub">${(c.xpMax - (c.xp || 0)).toLocaleString()} XP to go${c.rested ? ` · ${c.rested.toLocaleString()} rested` : ''}</span></div>`}
      <div class="card"><span class="k">Bags</span><span class="v">${total - used} free</span><span class="sub">${used}/${total} used</span></div>
      ${lg ? `<div class="card link" data-tab="grinds"><span class="k">Last grind</span><span class="v">${gph(lg.perHour)}/hr</span><span class="sub">${esc(last.name || '')} · ${dur(lg.secs)}</span></div>` : ''}
    </div>`;
    // every cooldown in one list: items you carry (#16) and professions
    const cds = cooldowns();
    if (cds.length) h += `<h2>Cooldowns</h2>${cdList(cds)}`;
    // what's out of date and changes the advice below (the full list is on the System tab)
    const stale = freshness().filter((f) => f.st !== 'ok' && ['snap', 'ah', 'bank', 'pack'].includes(f.key));
    if (stale.length) h += `<div class="list fresh">${stale.map((f) => `<div class="li link" data-tab="${f.tab}"><span class="dot ${f.st}"></span><div class="grow">${esc(f.label)}: ${f.t ? 'saved ' + ago(f.t) : FRESH_LABEL.never}<div class="sub">${esc(f.how)}, so the steps below use current data</div></div></div>`).join('')}</div>`;
    h += window.CC.next ? window.CC.next.html() : '<div class="empty">Loading…</div>';
    return h;
  };

  // Profession cooldowns for any profession, read from the game: recipes it reported on cooldown when the
  // window was last open, plus crafts logged with a cooldown (so one stays listed, "ready now", after it ends).
  // Recipes that share one cooldown (all Transmutes) end at the same moment and show as one row.
  function cooldowns(prof) {
    const best = {}, iconOf = {};
    const put = (name, ends, icon, p) => { if (icon) iconOf[name] = icon; if (!best[name] || ends > best[name].ends) best[name] = { name, ends, prof: p || (best[name] || {}).prof }; };
    Object.values(CH.professions || {}).forEach((p) => arr(p.recipes).forEach((r) => { if (r.icon) iconOf[r.name] = r.icon; if (r.cooldownEnds) put(r.name, r.cooldownEnds, r.icon, p.name); }));
    arr(CH.journal).forEach((e) => { if (e && e.e === 'cooldownCraft' && e.name && e.readyAt) put(e.name, e.readyAt); });
    const groups = {};
    Object.values(best).forEach((c) => { const k = c.name.split(':')[0] + '|' + Math.round(c.ends / 300); (groups[k] = groups[k] || []).push(c); });
    return Object.values(groups).map((g) => {
      const c = g[0];
      return { name: g.length > 1 ? `${c.name.split(':')[0]} (${g.length} recipes share this cooldown)` : c.name, icon: iconOf[c.name], ends: Math.max(...g.map((x) => x.ends)), prof: g.map((x) => x.prof).find(Boolean) };
    }).concat(itemCooldowns()).filter((c) => !prof || c.prof === prof).sort((a, b) => a.ends - b.ends);
  }
  // Items on cooldown (Salt Shaker, Hearthstone, on-use trinkets), from the game's timers in the snapshot
  // (#16): prof null, item = its id. A long one stays after it ends while you have the item ("ready now").
  function itemCooldowns() {
    // a short one (Hearthstone, a potion) that has ended is just ready: only a long one says "ready now"
    const now = Date.now() / 1000;
    return arr((CH.snap || {}).itemCooldowns).filter((r) => r && r.id && r.readyAt && (r.readyAt > now || (r.duration || 0) >= 7200)).map((r) => {
      const m = /\[([^\]]+)\]/.exec(r.link || '');
      return { name: (m && m[1]) || ((gdItem(r.id) || [])[0]) || 'Item ' + r.id, icon: r.icon, ends: r.readyAt, prof: null, item: r.id };
    });
  }
  // time left on a cooldown, rounded up to the minute: "47m", "3h 12m", "2d 4h"
  function cdLeft(s) {
    s = Math.ceil(s / 60) * 60;
    return s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : dur(s);
  }
  // the cooldown rows (Overview, and each profession's own on Professions): what it is, then how long is
  // left with the clock time under it, or "Ready now". The page redraws every minute, so the count stays true.
  function cdList(cds, showProf = true) {
    const now = Date.now() / 1000;
    return `<div class="list cds">${cds.map((c) => {
      const left = c.ends - now;
      const what = c.prof ? (showProf ? `${esc(c.prof)} cooldown` : 'Cooldown') : 'Item cooldown';
      const when = left > 0 ? `<div>Ready in ${cdLeft(left)}</div><div class="sub">${esc(fmtTime(c.ends))}</div>` : '<span class="pos">Ready now</span>';
      return `<div class="li">${icon(c.icon, { size: 'sm' })}<div class="grow"><div>${esc(c.name)}</div><div class="sub">${what}</div></div><div class="num">${when}</div></div>`;
    }).join('')}</div>`;
  }

  // ------------------------------------------------------------ character
  const LEFT = ['Head', 'Neck', 'Shoulder', 'Back', 'Chest', 'Shirt', 'Tabard', 'Wrist'];
  const RIGHT = ['Hands', 'Waist', 'Legs', 'Feet', 'Finger1', 'Finger2', 'Trinket1', 'Trinket2'];
  const WEAP = ['MainHand', 'OffHand', 'Ranged'];
  const LABEL = { Finger1: 'Ring', Finger2: 'Ring', Trinket1: 'Trinket', Trinket2: 'Trinket', MainHand: 'Main Hand', OffHand: 'Off Hand', Ranged: 'Wand', Back: 'Back' };
  V.character = function () {
    const s = CH.snap || {}, st = s.stats || {};
    const eq = {};
    arr(s.equipped).forEach((e) => (eq[e.slotName] = e));
    const slot = (name, side) => {
      const e = eq[name];
      if (!e) return `<div class="gs ${side}">${emptySlot(LABEL[name] || name)}<div class="gt"><span class="dim">${LABEL[name] || name}</span></div></div>`;
      const it = item(e.item) || {};
      const broken = e.durMax && e.dur / e.durMax < 0.25 ? ' <span class="neg">damaged</span>' : '';
      // a soft ring on the slot when something you own would do better here (js/advice.js)
      const up = window.CC && CC.advice ? CC.advice.slotHint(e.slot) : null;
      const hint = up ? `<span class="sub pos" data-item="${esc(up.key)}">${esc(up.name)} (${up.where === 'bank' ? 'bank' : 'bags'}) +${up.gain.toFixed(1)} ${esc(up.spec)}</span>` : '';
      return `<div class="gs ${side}">${icon(e.icon || it.icon, { item: e.item, q: it.q, size: 'lg', mark: up ? { cls: 'adv-slot' } : null })}<div class="gt">${itemName$(e.item, e.link)}<span class="sub">${it.ilvl ? 'ilvl ' + it.ilvl : ''}${broken}</span>${hint}</div></div>`;
    };
    const b = st.base || {};
    const stat = (k, v) => `<div class="st"><span>${k}</span><b>${v == null ? '–' : v}</b></div>`;
    const sd = st.spellDamage || {};
    const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
    const stats = `<div class="stats"><div>
      <h4>Attributes</h4>${stat('Strength', (b.str || {}).total)}${stat('Agility', (b.agi || {}).total)}${stat('Stamina', (b.sta || {}).total)}${stat('Intellect', (b.int || {}).total)}${stat('Spirit', (b.spi || {}).total)}${stat('Armor', st.armor)}</div><div>
      <h4>Spell</h4>${stat('Healing', st.healing)}${stat('Shadow damage', sd.shadow)}${stat('Holy damage', sd.holy)}${stat('Spell crit', r1(st.spellCrit) != null ? r1(st.spellCrit) + '%' : null)}${stat('Mana regen', st.manaRegen != null ? Math.round(st.manaRegen * 5) + ' mp5' : null)}${stat('Regen while casting', st.manaRegenCasting != null ? Math.round(st.manaRegenCasting * 5) + ' mp5' : null)}
    </div></div>`;
    let h = `<div class="charlay"><div class="cmain"><div class="sheet"><div class="col">${LEFT.map((n) => slot(n, 'l')).join('')}</div><div class="col">${RIGHT.map((n) => slot(n, 'r')).join('')}</div>
      <div class="weap">${WEAP.map((n) => slot(n, 'l')).join('')}</div></div>`;
    const taxi = Object.entries(CH.taxi || {}).filter(([n]) => !/^zzOLD/.test(n)).sort((a, b) => a[0].localeCompare(b[0]));
    const tl = taxi.length ? Math.max(...taxi.map(([, t]) => t.last || 0)) : null;
    h += `<h2>Flight paths <span class="dim small">${taxi.length} known</span> ${savedPill(tl, 30 * 24 * HOUR)}</h2>`;
    if (!taxi.length) h += '<div class="empty">Talk to any flight master once, then Sync.</div>';
    else {
      // grouped by continent; the flight map only lists the continent you're on
      const groups = {};
      taxi.forEach(([n, t]) => { if (/^zzOLD/.test(n)) return; const k = (t && t.continent) || 'Continent not noted yet'; (groups[k] = groups[k] || []).push(n); });
      Object.entries(groups).sort().forEach(([k, names]) => { h += `<div class="small dim">${esc(k)}</div><div class="chips">${names.map((n) => `<span class="chip">${esc(n)}</span>`).join('')}</div>`; });
      const read = CH.taxiRead || {};
      ['Eastern Kingdoms', 'Kalimdor'].filter((k) => !read[k]).forEach((k) => { h += `<div class="dim small">${k}: open a flight map there once, then Sync, to save its flight paths.</div>`; });
    }
    h += `</div><div class="cside">${stats}`;
    const sets = arr(s.gearSets);
    if (sets.length) {
      h += `<h2>Gear sets</h2><div class="sets">`;
      sets.forEach((set) => {
        h += `<div class="set"><div class="sethd">${esc(set.name)}${set.equipped ? ' <span class="tag">worn</span>' : ''}${set.numLost ? ` <span class="neg small">${set.numLost} missing</span>` : ''}</div><div class="row">`;
        arr(set.items).forEach((x) => { const it = byId(x.id); h += it ? icon(it.icon, { item: it.key, q: it.q, size: 'sm' }) : anyItemIcon(x.id, { size: 'sm' }); });
        h += '</div></div>';
      });
      h += '</div>';
    }
    const buffs = arr(s.buffs);
    if (buffs.length) h += `<h2>Buffs at last Sync</h2><div class="row">${buffs.map((x) => icon(x.icon, { size: 'sm', spell: x.spell && SPELLS[x.spell] ? x.spell : null, tip: [{ l: x.name }, { l: x.left ? dur(x.left) + ' left' : '', lc: '9a9890' }] })).join('')}</div>`;
    return h + '</div></div>';
  };

  // ------------------------------------------------------------ bags
  function bagFrame(b, filter, label) {
    const bySlot = {};
    arr(b.items).forEach((x) => (bySlot[x.slot] = x));
    const cells = [];
    const compact = /keyring/i.test(b.name || '');
    for (let s = 1; s <= (b.slots || 0); s++) {
      const x = bySlot[s];
      if (!x) { if (!compact) cells.push(emptySlot()); continue; }
      const mark = window.CC && CC.advice ? CC.advice.markOf(x.item) : null;
      const hide = (filter && !itemName(x.item, x.link).toLowerCase().includes(filter)) || (STATE.bagFlag && !(mark && mark.flag === STATE.bagFlag));
      cells.push(icon(x.icon || (item(x.item) || {}).icon, { item: x.item, q: x.q, count: x.count, dim: hide, mark }));
    }
    const name = label || (b.id === 0 ? 'Backpack' : b.name || 'Bag ' + b.id);
    return `<div class="bagf${b.slots > 24 && !compact ? ' wide' : ''}"><div class="baghd">${b.link ? itemIcon(keyOf(b.link), { size: 'xs' }) : ''}<span>${esc(name)}</span><span class="dim">${b.used || 0}/${b.slots}</span></div><div class="cells">${cells.join('')}</div></div>`;
  }
  V.bags = function () {
    const f = (STATE.bagFilter || '').toLowerCase();
    const s = CH.snap || {};
    const bags = arr(s.bags);
    const used = bags.reduce((a, b) => a + (b.used || 0), 0), total = bags.reduce((a, b) => a + (b.slots || 0), 0);
    let h = `<div class="toolbar lift"><input class="search" id="bagsearch" placeholder="Search bags and bank" value="${esc(STATE.bagFilter || '')}"><span class="dim">${used}/${total} slots used · ${money(((s.character || {}).money))}</span></div>`;
    // what to do with things: a quiet mark on each item, the reason in its tooltip; a chip shows only those
    if (window.CC && CC.advice) h += CC.advice.chipsHTML(STATE.bagFlag);
    h += `<div class="bags">${bags.map((b) => bagFrame(b, f)).join('') || '<div class="empty">Not saved yet.</div>'}</div>`;
    const bank = CH.bank;
    h += `<h2>Bank ${savedPill(bank && bank.taken, 3 * 24 * HOUR)}</h2>`;
    if (bank) {
      const frames = arr(bank.bags).filter((b) => !/keyring/i.test(b.name || '')).map((b) => ({ b, html: bagFrame(b, f, /bank|tab/i.test(b.name || '') || (b.id < 0 || b.id > 5) && !b.link ? (b.name && !/^Bag -?\d+$/.test(b.name) ? b.name : 'Bank') : null) }));
      const wide = frames.filter((x) => x.b.slots > 24), rest = frames.filter((x) => x.b.slots <= 24);
      h += `<div class="bankwrap">${wide.map((x) => x.html).join('')}<div class="bags">${rest.map((x) => x.html).join('')}</div></div>`;
    } else h += '<div class="empty">Open your bank once in game, then Sync.</div>';
    const mail = CH.mail;
    if (mail && arr(mail.list).length) {
      h += `<h2>Mailbox ${savedPill(mail.taken, 3 * 24 * HOUR)}</h2><div class="list">`;
      arr(mail.list).forEach((m) => {
        h += `<div class="li"><div class="grow"><div>${esc(m.subject)}</div><div class="sub">${esc(m.sender)} · ${m.daysLeft != null ? Math.floor(m.daysLeft) + ' days left' : ''}</div></div><div class="row">${arr(m.items).map((x) => itemIcon(x.item, { size: 'sm', count: x.count })).join('')}</div><div class="num">${m.money ? money(m.money) : ''}</div></div>`;
      });
      h += '</div>';
    }
    return h;
  };

  // ------------------------------------------------------------ talents
  // Lay out talent nodes from their in-game positions. Positions come on
  // a fixed grid (about 600 apart); a big jump in x starts the next tree.
  // Stray nodes far below the trees (the spec badge) are left out.
  function gridStep(vals) {
    const u = [...new Set(vals)].sort((a, b) => a - b);
    const d = u.slice(1).map((v, i) => v - u[i]).filter((x) => x > 0);
    if (!d.length) return 1;
    const count = {};
    d.forEach((x) => (count[x] = (count[x] || 0) + 1));
    return Number(Object.entries(count).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]);
  }
  function treeLayout(nodes) {
    nodes = nodes.filter((n) => n.x != null && n.y != null);
    if (!nodes.length) return [];
    const ys = nodes.map((n) => n.y).sort((a, b) => a - b);
    const ystep = gridStep(ys);
    const med = ys[Math.floor(ys.length / 2)];
    nodes = nodes.filter((n) => Math.abs(n.y - med) <= ystep * 12);
    const xstep = gridStep(nodes.map((n) => n.x));
    const xs = [...new Set(nodes.map((n) => n.x))].sort((a, b) => a - b);
    const groups = [[xs[0]]];
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] > xstep * 1.5) groups.push([]);
      groups[groups.length - 1].push(xs[i]);
    }
    const minY = Math.min(...nodes.map((n) => n.y));
    return groups.map((g) => {
      const lo = g[0];
      const set = new Set(g);
      const ns = nodes.filter((n) => set.has(n.x)).map((n) => Object.assign({ col: Math.round((n.x - lo) / xstep) + 1, row: Math.round((n.y - minY) / ystep) + 1 }, n));
      return { nodes: ns, cols: Math.max(...ns.map((n) => n.col)), rows: Math.max(...ns.map((n) => n.row)) };
    });
  }
  // the trees of a spec, laid out, each with its points
  function specTrees(sp) {
    let trees = arr(sp && sp.traits && sp.traits.trees).map((t) => arr(t.nodes)).filter((n) => n.length);
    if (!trees.length && sp && sp.traits && arr(sp.traits.nodes).length) trees = [arr(sp.traits.nodes)];
    if (!trees.length || trees.every((t) => t.every((n) => n.x == null))) return null;
    const laid = trees.length >= 2 ? trees.map((t) => { const L = treeLayout(t); return L.length ? { nodes: L.flatMap((g) => g.nodes), cols: Math.max(...L.map((g) => g.cols)), rows: Math.max(...L.map((g) => g.rows)) } : null; }).filter(Boolean) : treeLayout(trees[0]);
    laid.forEach((t) => (t.points = t.nodes.reduce((a, n) => a + (n.rank || 0), 0)));
    return laid;
  }
  function specLabel(sp) {
    if (!sp) return null;
    // Forever answers the spec-name call with the class ("Priest"), so name the spec by its biggest tree
    const cls = ((CH.snap || {}).character || {}).class;
    if (sp.specName && sp.specName !== cls) return sp.specName;
    const names = TREE_NAMES[((CH.snap || {}).character || {}).classFile] || [];
    const t = specTrees(sp);
    if (!t || !t.length) return null;
    let best = 0;
    t.forEach((x, i) => { if (x.points > t[best].points) best = i; });
    return `${names[best] || 'Tree ' + (best + 1)} ${t.map((x) => x.points).join('/')}`;
  }
  const TREE_NAMES = { PRIEST: ['Discipline', 'Holy', 'Shadow'], MAGE: ['Arcane', 'Fire', 'Frost'], WARLOCK: ['Affliction', 'Demonology', 'Destruction'], DRUID: ['Balance', 'Feral', 'Restoration'], PALADIN: ['Holy', 'Protection', 'Retribution'], SHAMAN: ['Elemental', 'Enhancement', 'Restoration'], WARRIOR: ['Arms', 'Fury', 'Protection'], ROGUE: ['Assassination', 'Combat', 'Subtlety'], HUNTER: ['Beast Mastery', 'Marksmanship', 'Survival'] };
  // the spell-rank check above the bars: what is below your best rank, and what the trainer has
  function ranksHtml(R, RS) {
    const lvl = (x) => (x.level ? ` <span class="dim">level ${x.level}</span>` : '');
    const rk = (x) => (x.rank != null ? ` ${x.rank}` : '');
    let h = '<section class="ranks"><h2>Spell ranks</h2>';
    if (RS && RS.outdated.length) {
      h += `<p class="need">${RS.outdated.length} spell${RS.outdated.length > 1 ? 's' : ''} on this spec's bars ${RS.outdated.length > 1 ? 'are' : 'is'} below the best rank you know. Drag the new rank from your spellbook onto the bar:</p><ul>${RS.outdated.map((o) => `<li>${esc(o.name)}: rank ${o.rank} on the bar, you know rank ${o.best}${o.key ? ` <span class="dim">(${esc(o.key)})</span>` : ''}</li>`).join('')}</ul>`;
    } else if (RS) h += `<p>Every ranked spell on this spec's bars is your best rank${RS.unranked.length ? ` (${RS.unranked.length} with no rank in your spellbook to compare)` : ''}.</p>`;
    if (!R.trainer) h += '<p class="dim">Your class trainer hasn\'t been read yet: open its window once in game, then /reload, and new ranks to train show here.</p>';
    else {
      const when = R.trainer.taken ? savedPill(R.trainer.taken, 14 * 24 * HOUR) : '';
      h += R.train.length
        ? `<p class="need">To train now${R.trainCost ? ` (${money(R.trainCost)} in all)` : ''}:</p><ul>${R.train.map((x) => `<li>${esc(x.name)}${rk(x)}${lvl(x)}${x.cost ? ' ' + money(x.cost) : ''}</li>`).join('')}</ul>`
        : '<p>Nothing new to train for your level.</p>';
      const next = R.later.filter((x) => x.level === (R.later[0] || {}).level);
      if (next.length) h += `<p class="dim">Next at level ${next[0].level}: ${next.map((x) => esc(x.name) + rk(x)).join(', ')}</p>`;
      h += `<p class="foot-note">From the trainer${R.trainer.npc ? ' ' + esc(R.trainer.npc) : ''} ${when}</p>`;
    }
    const out = arr(R.reagents).filter((r) => !r.have);
    if (out.length) h += `<p class="need">No ${[...new Set(out.map((r) => esc(r.name)))].join(' or ')} in your bags, for ${out.map((r) => esc(r.spell)).join(', ')}.</p>`;
    // spells only a book teaches (no trainer has them)
    if (R.books && R.books.now.length) {
      const from = (b) => b.sources.slice(0, 2).map((x) => esc(x.name) + (x.zone ? ', ' + esc(x.zone) : '')).join('; ');
      h += `<p class="need">From a book, not the trainer (you don't know these yet):</p><ul>${R.books.now.map((b) => {
        const p = planPrice(b.item);
        return `<li><span data-item="item:${b.item}">${esc(b.book)}</span>: ${esc(b.spell)}${b.rank > 1 ? ' ' + b.rank : ''}${p ? ' · ' + money(p) + ' on your AH' : ''} <span class="dim">${from(b)}</span></li>`;
      }).join('')}</ul>`;
    }
    if (R.books && R.books.raid.length) h += `<p class="dim">From raids: ${R.books.raid.map((b) => `<span data-item="item:${b.item}">${esc(b.book)}</span> (${esc(b.sources[0].zone || '')})`).join(', ')}</p>`;
    return h + '</section>';
  }
  V.talents = function () {
    const raw = CH.specs || {};
    const specs = Object.entries(raw).map(([k, sp]) => ({ sp, i: Number(k) })).filter((x) => x.sp && (x.i === 1 || x.i === 2));
    if (!specs.length) return '<div class="empty">Talents not saved yet.</div>';
    const active = (CH.snap || {}).activeSpec;
    const cur = STATE.spec && specs.find((x) => x.i === STATE.spec) ? STATE.spec : active || specs[0].i;
    let h = `<div class="seg">${[1, 2].map((i) => {
      const x = specs.find((s) => s.i === i);
      return `<button data-spec="${i}" class="${cur === i ? 'on' : ''}">${x ? esc(specLabel(x.sp) || 'Spec ' + i) : 'Spec ' + i}${active === i ? ' · active' : ''}</button>`;
    }).join('')}</div>`;
    let sp = (specs.find((x) => x.i === cur) || {}).sp;
    const lo = Object.values(CH.loadouts || {}).sort((a, b) => (b.taken || 0) - (a.taken || 0))[0];
    if ((!sp || !sp.traits) && lo && cur !== active) {
      sp = Object.assign({}, sp || {}, { traits: lo, talentsTaken: lo.taken });
      h += `<p class="dim small">Talents read from the game's saved build for your other spec, without switching.</p>`;
    }
    if (!sp) return h + `<div class="empty">This spec hasn't been seen yet. Switch to it in game and Sync.</div>`;
    const classFile = ((CH.snap || {}).character || {}).classFile;
    const names = TREE_NAMES[classFile] || [];
    if (sp.traits) {
      let trees = arr(sp.traits.trees).map((t) => arr(t.nodes)).filter((n) => n.length);
      if (!trees.length && arr(sp.traits.nodes).length) trees = [arr(sp.traits.nodes)]; // saved by addon 1.0
      if (trees.length && trees.every((t) => t.every((n) => n.x == null))) {
        // older save without positions: just list the talents taken
        h += `<div class="tree"><div class="row wrap">${trees.flat().map((n) => icon(n.icon || (SPELLS[n.spell] || {}).icon, { spell: SPELLS[n.spell] ? n.spell : null, tip: [{ l: n.name }, { l: `Rank ${n.rank}/${n.max}`, lc: 'ffd100' }], badge: `${n.rank}/${n.max}` })).join('')}</div><p class="dim small">Sync again with the new version to see the full trees.</p></div>`;
        trees = [];
      }
      const cols = trees.length ? specTrees(sp) || [] : [];
      h += `<div class="trees">${cols.map((t, i) => {
        const pts = t.points;
        const cells = t.nodes.map((n) => {
          const st = !n.rank ? 'off' : n.rank >= n.max ? 'max' : 'part';
          return `<div class="tn ${st}" style="grid-column:${n.col};grid-row:${n.row}">${icon(n.icon, { spell: n.spell, rank: n.rank, max: n.max, badge: `${n.rank}/${n.max}`, dim: !n.rank })}</div>`;
        }).join('');
        return `<div class="tree"><div class="treehd"><span>${esc(names[i] || 'Tree ' + (i + 1))}</span><b>${pts}</b></div><div class="tgrid" style="--cols:${t.cols}">${cells}</div></div>`;
      }).join('')}</div>`;
      h += `<p class="foot-note">${sp.traits.points} points ${savedPill(sp.talentsTaken, cur === active ? 6 * HOUR : 14 * 24 * HOUR)}</p>`;
    } else if (sp.talents) {
      h += `<div class="trees">${arr(sp.talents.tabs).map((tab) => `<div class="tree"><div class="treehd"><span>${esc(tab.name)}</span><b>${tab.points}</b></div><div class="tgrid" style="--cols:4">${arr(tab.talents).map((x) => `<div class="tn ${!x.rank ? 'off' : x.rank >= x.max ? 'max' : 'part'}" style="grid-column:${x.col};grid-row:${x.tier}">${icon(x.icon, { tip: [{ l: x.name }, { l: `Rank ${x.rank}/${x.max}`, lc: 'ffd100' }], badge: `${x.rank}/${x.max}`, dim: !x.rank })}</div>`).join('')}</div></div>`).join('')}</div>`;
    }
    const bars = arr(sp.actionBars);
    // spell ranks (js/spells.js, the one check): bars below your best rank, ranks the trainer has for you
    const R = window.CCSpells ? window.CCSpells.check(CH, GD, window.CC && CC.gear ? { source: CC.gear.raidSource, row: CC.gear.raidRow } : null) : null;
    const RS = R && R.specs.find((x) => x.spec === cur);
    const old = {};
    if (RS) RS.outdated.forEach((o) => { old[o.slot] = o; });
    if (R) h += ranksHtml(R, RS);
    h += `<div class="grid2 tbars"><section><h2>Action bars ${savedPill(sp.barsTaken, cur === active ? 6 * HOUR : 14 * 24 * HOUR)}</h2>`;
    if (!bars.length) h += '<div class="empty">Not saved yet. Switch to this spec in game and Sync.</div>';
    else {
      const bySlot = {};
      bars.forEach((a) => (bySlot[a.slot] = a));
      // the game's action slots, named the way its Action Bars settings name them
      const cls = ((CH.snap || {}).character || {}).classFile;
      const FORM = { PRIEST: ['Shadowform'], DRUID: ['Cat Form', 'Prowl', 'Bear Form', 'Moonkin Form'], ROGUE: ['Stealth'], WARRIOR: ['Battle Stance', 'Defensive Stance', 'Berserker Stance'] }[cls] || [];
      const rows = [[1, 'Action Bar 1'], [13, 'Action Bar 1, page 2'],
        ...[73, 85, 97, 109].map((st, k) => [st, `Action Bar 1${FORM[k] ? ` (${FORM[k]})` : `, form ${k + 1}`}`]),
        [61, 'Action Bar 2'], [49, 'Action Bar 3'], [25, 'Action Bar 4'], [37, 'Action Bar 5'], [145, 'Action Bar 6'], [157, 'Action Bar 7'], [169, 'Action Bar 8']];
      h += '<div class="abars">';
      rows.forEach(([start, lbl]) => {
        const cells = [];
        let any = false;
        for (let s = start; s < start + 12; s++) {
          const a = bySlot[s];
          if (!a) { cells.push(emptySlot()); continue; }
          any = true;
          const o = old[s];
          if (o) cells.push(icon(a.icon, { tip: [{ l: o.name }, { l: `Rank ${o.rank} on this bar: you know rank ${o.best}`, lc: 'e9a23b' }], key: a.key, badge: `${o.rank}/${o.best}`, cls: 'oldrank' }));
          else if (a.kind === 'spell' && SPELLS[a.id]) cells.push(icon(a.icon, { spell: a.id, key: a.key }));
          else if (a.kind === 'item' && byId(a.id)) cells.push(icon(a.icon, { item: byId(a.id).key, key: a.key }));
          else {
            const lines = [{ l: a.name || a.kind }];
            if (a.kind === 'macro') { lines.push({ l: 'Macro', lc: '9a9890' }); (a.body || '').split('\n').filter(Boolean).forEach((ln) => lines.push({ l: ln, lc: 'cfd6e6' })); }
            cells.push(icon(a.icon, { tip: lines, key: a.key }));
          }
        }
        if (any) h += `<div class="abar"><span class="lbl">${lbl}</span>${cells.join('')}</div>`;
      });
      h += '</div>';
    }
    const macros = arr((CH.snap || {}).macros);
    h += '</section><section>';
    h += macros.length ? `<h2>Macros</h2><div class="list macros">${macros.map((m) => `<div class="li">${icon(m.icon, { size: 'sm' })}<div class="grow"><div>${esc(m.name)}</div><pre>${esc(m.body)}</pre></div></div>`).join('')}</div>` : '<h2>Macros</h2><div class="empty">No macros saved.</div>';
    // the addons installed for this character (#95), enabled ones first
    const addons = (CH.snap || {}).addons;
    if (addons) {
      const list = arr(addons).filter((x) => x && x.name).sort((a, b) => (b.enabled === true) - (a.enabled === true) || String(a.title || a.name).localeCompare(String(b.title || b.name)));
      h += `<h2>Addons</h2>${list.length ? `<div class="list addons">${list.map((x) => `<div class="li"><div class="grow"><div>${esc(x.title || x.name)}</div><div class="sub">${esc([x.version, x.enabled === false ? 'turned off' : x.loaded ? 'on' : x.enabled ? 'on, not loaded' : null].filter(Boolean).join(' · '))}</div></div></div>`).join('')}</div>` : '<div class="empty">None read.</div>'}`;
    }
    return h + '</section></div>';
  };

  // ------------------------------------------------------------ grinds
  // poor (gray) loot: worth what a vendor pays, whatever an AH listing asks
  const isGray = (l, it) => (l.q != null ? l.q : it.q) === 0;
  function trackerStats(t) {
    const secs = Math.max(1, t.secs || ((t.finish || t.last || t.start) - t.start - (t.pausedSecs || 0)));
    const hrs = secs / 3600;
    const coin = t.coin != null ? t.coin : (t.bySource || {}).loot || 0;
    // always re-price loot with today's prices (a grind saved before an AH scan
    // would otherwise keep vendor values forever); items never priced are counted
    let vendor = 0, ah = 0, unpriced = 0;
    Object.entries(t.loot || {}).forEach(([id, l]) => {
      const it = item(l.item) || byId(l.id || id) || {};
      vendor += (it.sell || 0) * l.count;
      if (isGray(l, it)) { ah += (it.sell || 0) * l.count; return; }   // grays only ever go to a vendor (#131)
      const pp = planPrice(l.id || id);
      if (pp == null) unpriced += 1;
      ah += Math.max(pp != null ? pp : 0, it.sell || 0) * l.count;   // never below what a vendor pays
    });
    return { secs, hrs, coin, vendor, ah, unpriced, total: coin + ah, perHour: (coin + ah) / hrs };
  }
  // The one gold-per-hour for Claude (snapshot grinds and runs, the brief): the same numbers as the
  // Grinds and Dungeons tabs, plus a range and whether the tracking is complete. No agent works out
  // gold per hour itself; it quotes these fields (docs/FEATURES.md, "Gold per hour").
  //   gph       coin + loot at your AH median (vendor price when never seen on the AH, when a vendor pays more, and for gray items), per hour
  //   gph_low   coin + loot at vendor price: what it is worth for sure
  //   gph_high  coin + loot at the highest median your scans saw in the 7 days before it ended
  // All before the AH's 5% cut, whether the loot was sold or not. Copper per hour.
  const WEEK = 7 * 86400;
  function goldOf(t, opts) {
    const st = trackerStats(t);
    const end = t.finish || t.last || t.start || 0;
    let high = 0;
    Object.entries(t.loot || {}).forEach(([id, l]) => {
      const it = item(l.item) || byId(l.id || id) || {};
      if (isGray(l, it)) { high += (it.sell || 0) * l.count; return; }
      const obs = arr(((((CH && CH.ah) || {}).prices || {})[String(l.id || id)] || {}).obs).filter((o) => o && o.t && o.t <= end + 3600 && o.t >= end - WEEK && (o.med || o.min));
      const best = obs.reduce((m, o) => Math.max(m, o.med || o.min), 0);
      const pp = planPrice(l.id || id);
      high += Math.max(best, pp != null ? pp : 0, it.sell || 0) * l.count;
    });
    const per = (v) => Math.round(v / st.hrs);
    const why = [];
    if ((opts || {}).live || (!t.finish && !t.ended)) why.push('still running: numbers as of the last save');
    if (t.ended === 'away') why.push('ended by the addon after time away or a crash: the end time is its last counted event');
    if (t.paused) why.push('paused');
    if (st.secs < 600) why.push('under 10 minutes: too short to quote as a rate');
    if (t.fromJournal) why.push('rebuilt from the journal (before the addon tracked runs): kills from XP, no bosses');
    return { hours: +(st.secs / 3600).toFixed(2), coin: st.coin, itemsValue: Math.round(st.ah), itemsVendor: Math.round(st.vendor), itemsUnpriced: st.unpriced,
      gph: per(st.total), gph_low: per(st.coin + st.vendor), gph_high: per(st.coin + Math.max(high, st.ah)),
      complete: why.length === 0, incomplete: why, basis: 'copper per hour, before the 5% AH cut, sold or not' };
  }
  function lootStrip(t, n) {
    const list = Object.entries(t.loot || {}).map(([id, l]) => Object.assign({ id }, l, { q: l.q != null ? l.q : (item(l.item) || {}).q || 0 }))
      .sort((a, b) => b.q - a.q || b.count - a.count);
    return list.slice(0, n || 24).map((l) => { const id = l.id || idByName(l.name); return l.item ? itemIcon(l.item, { count: l.count, size: 'sm' }) : gdItem(id) ? anyItemIcon(id, { count: l.count, size: 'sm' }) : icon(null, { size: 'sm', count: l.count, tip: [{ l: l.name || '?' }] }); }).join('');
  }
  function deStrip(g) {
    const d = Object.values(g.disenchants || {});
    if (!d.length) return '';
    return `<div class="destrip"><span class="dim small">Disenchanted</span>${d.map((x) => `${x.item ? itemIcon(x.item, { size: 'xs', count: x.count }) : ''}<span class="arrow">→</span>${Object.values(x.out || {}).map((o) => (o.item ? itemIcon(o.item, { size: 'xs', count: o.count }) : '')).join('')}`).join('<span class="gap"></span>')}</div>`;
  }
  // items farmed for (/cc target): how many dropped, and how many the kills should have given (the
  // addon works it out from Drops.lua: only chances ForeverDB measured on Forever, never Classic)
  function targetsLine(g) {
    const t = arr(g.targets);
    if (!t.length) return '';
    return `<div class="small">${t.map((x) => `${esc(x.name || '?')}: <b>${x.got || 0}</b>${x.expected != null ? ` <span class="dim">of ${x.expected.toFixed(2)} expected from ${x.kills} kills (Forever rate, ${x.sample}+ kills measured)</span>` : x.rated ? '' : ` <span class="dim">in ${x.kills || 0} kills · Forever rate unknown</span>`}`).join(' · ')}</div>`;
  }
  function grindCard(g, live) {
    const s = trackerStats(g);
    // the app sees a /cc stop only once the game has saved it
    const liveTip = live ? `As of the last save (${fmtTime((CH.snap || {}).taken)}). A /cc stop shows here after the game saves: /reload or log out.` : '';
    const kills = Object.entries(g.killsBy || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, k]) => `${esc(killName(n))} ×${k}`).join(', ');
    return `<div class="grind${live ? ' live' : ''}">
      <div class="ghd"><span class="gname">${esc(g.name || 'Grind')}</span>${live ? `<span class="tag" title="${esc(liveTip)}">${g.paused ? 'paused' : 'running'}</span>` : ''}<span class="dim small">${fmtDay(g.start)} · ${dur(s.secs)}${g.startZone ? ' · ' + esc(g.startZone) : ''}</span></div>
      <div class="gnums"><div><span class="k">Per hour</span><span class="v">${gph(s.perHour)}</span></div><div><span class="k">Total</span><span class="v">${money(s.total, { short: true })}</span></div><div><span class="k">Gold looted</span><span class="v">${money(s.coin, { short: true })}</span></div><div><span class="k">Items</span><span class="v">${money(s.ah, { short: true })}</span></div><div><span class="k">Kills</span><span class="v">${g.kills || 0} <span class="dim small">${Math.round((g.kills || 0) / s.hrs)}/hr</span></span></div>${g.xp ? `<div><span class="k">XP/hr</span><span class="v">${Math.round(g.xp / s.hrs).toLocaleString()}</span></div>` : ''}</div>
      <div class="row wrap">${lootStrip(g) || '<span class="dim small">no drops</span>'}</div>
      ${targetsLine(g)}
      ${deStrip(g)}
      ${Object.keys(g.rep || {}).length ? `<div class="small">${Object.entries(g.rep).map(([f, n]) => `<span class="${n >= 0 ? 'pos' : 'neg'}">${n >= 0 ? '+' : ''}${n}</span> ${esc(f)}`).join(' · ')}</div>` : ''}
      ${kills ? `<div class="dim small">${kills}</div>` : ''}</div>`;
  }
  V.grinds = function () {
    let h = '';
    if (CH.grind) h += grindCard(CH.grind, true);
    const grinds = arr(CH.grinds).slice().reverse();
    if (!CH.grind && !grinds.length) h += `<div class="empty">No grinds yet. In game: <b>/cc start azshara</b> when you begin, <b>/cc stop</b> when you're done.</div>`;
    h += grinds.map((g) => grindCard(g)).join('');
    const sessions = arr(CH.sessions).slice().reverse();
    if (CH.session) sessions.unshift(Object.assign({ current: true }, CH.session));
    if (sessions.length) {
      h += `<h2>Play sessions <span class="dim small">automatic, login to logout</span></h2><div class="list">`;
      sessions.slice(0, 30).forEach((s) => {
        const t = trackerStats(s);
        h += `<div class="li"><div class="grow"><div>${fmtTime(s.start)}${s.current ? ' <span class="tag">now</span>' : ''}</div><div class="sub">${dur(t.secs)} · ${esc(Object.keys(s.zones || {}).join(', ') || s.startZone || '')} · ${s.kills || 0} kills</div></div><div class="row">${lootStrip(s, 8)}</div><div class="num">${gph(t.perHour)}/hr</div></div>`;
      });
      h += '</div>';
    }
    h += deathsView();
    return h;
  };
  // #90: from this computer's combat log (js/combatlog.js, while /combatlog is on in game): who hit you in the
  // 10 seconds before each death, and which creatures hit you hardest overall
  function deathsView() {
    const st = CC.combat && CC.combat.state, sum = st && CC.combat.api.summary(st);
    if (!sum) return '';
    const n = (x) => Number(x || 0).toLocaleString('en-US');
    let h = '';
    const deaths = arr(sum.deaths);
    if (deaths.length) {
      h += `<h2>What killed you <span class="dim small">the 10 seconds before each death, from this computer's combat log</span></h2><div class="list deaths">`;
      deaths.forEach((d) => {
        const who = arr(d.by).map((b) => `${b.count > 1 ? b.count + '× ' : ''}${esc(b.name)} ${n(b.dmg)} in ${b.hits} hit${b.hits === 1 ? '' : 's'}`).join(', ');
        h += `<div class="li"><div class="grow"><div>${esc(d.at)}</div><div class="sub">${who || 'nothing hit you in those 10 seconds'}</div></div><div class="num">${n(d.dmg)}</div></div>`;
      });
      h += '</div>';
    }
    const hard = arr(sum.npcs).filter((x) => x.taken && x.taken.hits >= 5).sort((a, b) => b.taken.dmg / b.taken.hits - a.taken.dmg / a.taken.hits).slice(0, 10);
    if (hard.length) {
      h += `<h2>Hits you hardest <span class="dim small">damage per hit, creatures with 5 hits or more</span></h2><div class="list">`;
      hard.forEach((x) => { h += `<div class="li"><div class="grow"><div>${esc(x.name)}</div><div class="sub">${n(x.taken.dmg)} in ${n(x.taken.hits)} hits</div></div><div class="num">${n(Math.round(x.taken.dmg / x.taken.hits))} a hit</div></div>`; });
      h += '</div>';
    }
    return h;
  }

  // ------------------------------------------------------------ quests
  // a reputation value (points from the start of Neutral, as QuestieDB gives them) as a standing index
  V.quests = function () {
    const qs = arr((CH.snap || {}).quests);
    let h = `<div class="toolbar lift"><span class="dim">${qs.length} in log · ${arr((CH.snap || {}).completedQuests).length.toLocaleString()} completed</span></div><div class="flow2">`;
    if (!qs.length) return h + '<div class="empty">No quests saved.</div>';
    let header = null;
    qs.forEach((q, qi) => {
      if (qi === 0) header = Symbol('start');
      if (q.header !== header) { h += `${typeof header !== 'symbol' ? '</div></div>' : ''}<div class="grp"><h3>${esc(q.header || 'Other')}</h3><div class="panel">`; header = q.header; }
      const done = q.ready || q.complete;
      h += `<div class="quest"><div class="qt"><span class="qlvl">${q.level || ''}</span><span class="qname">${esc(q.title)}</span>${done ? '<span class="tag ok">complete</span>' : q.failed ? '<span class="tag bad">failed</span>' : ''}${q.id ? `<a class="dim small" href="${QUEST_PAGE}${q.id}" target="_blank" rel="noopener" title="Turn-in, rewards and XP here come from QuestieDB Forever and your game; this opens the quest's Forever page on ForeverChanges">ForeverChanges page</a>` : ''}</div>`;
      arr(q.objectives).forEach((o) => { h += `<div class="qo ${o.done ? 'done' : ''}">${esc(o.text)}</div>`; });
      const rw = q.rewards;
      const gq = GD && GD.quests[q.id];
      if (gq) {
        const bits = [];
        const to = arr(gq.to)[0];
        if (to) bits.push(`<span>Turn in: <b>${esc(to[1])}</b>${to[2] ? ` <span class="dim">${esc(to[2])}${to[3] != null ? ' ' + to[3] + ', ' + to[4] : ''}</span>` : ''}</span>`);
        arr(gq.next).slice(0, 1).forEach((n) => bits.push(`<span>Next: ${esc(questName(n))}</span>`));
        arr(gq.rep).forEach((r) => bits.push(`<span class="${r[1] >= 0 ? 'pos' : 'neg'}">${r[1] >= 0 ? '+' : '−'}${Math.abs(r[1]).toLocaleString()} ${esc(String(r[0]))}</span>`));
        if (gq.min) bits.push(`<span>Req. level ${gq.min}</span>`);
        if (gq.xp && !(rw && rw.xp)) bits.push(`<span>${gq.xp.toLocaleString()} XP${gq.xpLv ? ` <span class="dim">(at ${gq.xpLv})</span>` : ''}</span>`);
        arr(gq.repReq).forEach((r) => { const need = repStanding(r[1]), have = myStanding(r[0]); bits.push(`<span class="${have != null && have >= need ? 'dim' : 'neg'}">Needs ${STANDING[need]} with ${esc(String(r[0]))}</span>`); });
        if (bits.length) h += `<div class="qinfo small">${bits.join(' · ')}</div>`;
        if (!rw && arr(gq.rewardAny).length) h += `<div class="qrw">${arr(gq.rewardAny).map(([id]) => anyItemIcon(id, { size: 'sm' })).join('')}<span class="dim small">rewards (accept the quest to see which you choose)</span></div>`;
        if (!rw && (arr(gq.reward).length || arr(gq.choice).length)) {
          const its = arr(gq.reward).map(([id, n]) => anyItemIcon(id, { size: 'sm', count: n > 1 ? n : undefined })).join('');
          const ch = arr(gq.choice).map(([id, n]) => anyItemIcon(id, { size: 'sm', count: n > 1 ? n : undefined })).join('');
          h += `<div class="qrw">${its}${ch ? `<span class="dim small">choose one</span>${ch}` : ''}${gq.money ? ` ${money(gq.money)}` : ''}</div>`;
        }
      }
      if (rw) {
        const its = arr(rw.items).map((r) => (r.item ? itemIcon(r.item, { size: 'sm', count: r.count }) : '')).join('');
        const ch = arr(rw.choices).map((r) => (r.item ? itemIcon(r.item, { size: 'sm', count: r.count }) : '')).join('');
        h += `<div class="qrw">${its}${ch ? `<span class="dim small">choose one</span>${ch}` : ''}${rw.money ? ` ${money(rw.money)}` : ''}${rw.xp ? ` <span class="dim small">${rw.xp.toLocaleString()} XP</span>` : ''}</div>`;
        h += rewardScores([...arr(rw.items), ...arr(rw.choices)].map((r) => r.item || r.id));
      } else if (gq) h += rewardScores([...arr(gq.reward), ...arr(gq.choice), ...arr(gq.rewardAny)].map(([id]) => id));
      h += '</div>';
    });
    return h + '</div></div></div>';
  };

  // which specs each reward upgrades, from the one scoring engine (js/advice.js rate)
  const rewardScores = (keys) => {
    const ADV = window.CC && window.CC.advice;
    if (!ADV || !ADV.rewardLine) return '';
    const lines = keys.filter(Boolean).map((k) => ADV.rewardLine(k)).filter(Boolean);
    return lines.length ? `<div class="qinfo small">${lines.join('<br>')}</div>` : '';
  };

  // ------------------------------------------------------------ professions
  // plain-text coins for tooltip lines ("1g 20s")
  const coinText = (c) => { c = Math.round(c || 0); const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cp = c % 100; return [g && g + 'g', s && s + 's', !g && (cp || !s) && cp + 'c'].filter(Boolean).join(' '); };
  // how many of an item you have, bags and bank
  function ownedCount(id) {
    let n = 0;
    const take = (bags) => arr(bags).forEach((b) => arr(b.items).forEach((x) => { const m = /item:(\d+)/.exec(x.item || x.link || ''); if (m && Number(m[1]) === Number(id)) n += x.count || 1; }));
    take((CH.snap || {}).bags); take((CH.bank || {}).bags);
    return n;
  }
  // a recipe's reagents as tooltip lines: what it takes, what you have, what it costs
  function reagentLines(r, cp) {
    const out = [{ l: 'Reagents', lc: 'ffd100', r: 'have · each', rc: '8a8f98' }];
    const priced = craftCost(r).parts;
    arr(r.reagents).forEach((g, i) => {
      const it = byId(g.id), gd = gdItem(g.id), have = ownedCount(g.id), need = g.need || 1;
      const pp = priced[i] || {}, each = pp.each ? (pp.from === 'vendor' ? 'vendor ' : '≈ ') + coinText(pp.each) : 'no price';
      out.push({ l: `${need}× ${anyItemName(g.id)}`, lc: QCOL[(it && it.q) != null ? it.q : gd ? gd[1] : 1] || 'ffffff', r: `${have} · ${each}`, rc: have >= need ? '1eff00' : 'ff6060' });
    });
    if (cp && cp.missing) out.push({ l: `Profit unknown: ${cp.missing} reagent${cp.missing > 1 ? 's have' : ' has'} no AH or vendor price yet (scan the AH)`, lc: '9d9d9d' });
    if (cp && !cp.missing) out.push({ l: `Cost ${coinText(cp.cost)} · sells ${coinText(cp.value)} · ${cp.profit >= 0 ? 'profit' : 'loss'} ${coinText(Math.abs(cp.profit))}`, lc: cp.profit >= 0 ? '1eff00' : 'ff6060' });
    return out;
  }
  // what a craft costs (reagents at AH median) against what the result sells for
  // what a craft's reagents cost: AH median, else about 4x a vendor-only reagent's sell price; missing = reagents with no price
  // what a vendor on your side charges for an item: the lowest price ForeverDB saw a vendor ask on Forever
  // (pack vend rows [npc, zone, x, y, price, seenOnForever, title, side, cost, rep]); null = no vendor sells it, as far as known
  function vendorPrice(id) {
    // a row that also asks a currency or items (v[8], #151) isn't a gold price
    const ps = vendRows(id).filter((v) => v[5] && v[4] > 0 && !v[8]).map((v) => v[4]);
    return ps.length ? Math.min(...ps) : null;
  }
  // a recipe's materials (#118): each reagent at your AH plan price or a vendor's price, whichever is lower;
  // a reagent with neither is counted in missing (never guessed from its vendor sell price)
  function craftCost(r) {
    let cost = 0, missing = 0;
    const parts = arr(r.reagents).map((g) => {
      const ah = planPrice(g.id), vend = vendorPrice(g.id), need = g.need || 1;
      const each = ah && vend ? Math.min(ah, vend) : ah || vend || null;
      if (each) cost += each * need; else missing++;
      return { id: g.id, need, each, from: each == null ? null : each === vend ? 'vendor' : 'ah' };
    });
    return { cost, missing, parts };
  }
  function craftProfit(r) {
    if (!r.output) return null;
    const v = planPrice(r.output);
    if (!v) return null;
    const makes = ((r.makesMin || 1) + (r.makesMax || r.makesMin || 1)) / 2;
    const { cost, missing, parts } = craftCost(r);
    const value = Math.round(v * makes * (1 - RULES.ahCut)); // the AH keeps its cut of the sale
    return { cost, value, profit: value - cost, missing, parts, makes, each: v };
  }
  // recipe sections: "Enchant Bracer - X" -> "Enchant Bracer"; otherwise the slot the result goes in
  const INV_SECTION = { 1: 'Head', 2: 'Neck', 3: 'Shoulders', 4: 'Shirts', 5: 'Chest', 20: 'Chest', 6: 'Waist', 7: 'Legs', 8: 'Feet', 9: 'Wrists', 10: 'Hands', 11: 'Rings', 12: 'Trinkets', 16: 'Back', 18: 'Bags', 19: 'Tabards', 13: 'Weapons', 17: 'Weapons', 21: 'Weapons', 22: 'Off hand', 23: 'Off hand', 14: 'Off hand', 15: 'Ranged', 26: 'Ranged' };
  function recipeSection(r) {
    const m = /^(.+?) - /.exec(r.name || '');
    if (m) return m[1];
    const g = r.output && gdItem(r.output);
    return (g && INV_SECTION[g[4]]) || 'Materials and other';
  }
  // the game's skill-up colours: 0 orange, 1 yellow, 2 green, 3 grey
  const DIFF = [['optimal', 'Always gives a skill point'], ['medium', 'Usually gives a skill point'], ['easy', 'Rarely gives a skill point'], ['trivial', 'No skill points']];
  V.professions = function () {
    const skills = arr((CH.snap || {}).skills).filter((s, i, all) => !s.isHeader && PROFESSION.test(s.name) && all.findIndex((y) => y.name === s.name) === i);
    const profs = Object.values(CH.professions || {}).filter((p) => p.name).sort((a, b) => arr(b.recipes).length - arr(a.recipes).length);
    // rank from the skill line, or from the profession window if the skill line didn't have it
    const ranked = skills.map((s) => { const p = (CH.professions || {})[s.name] || {}; return { name: s.name, rank: s.rank != null ? s.rank : p.rank, max: skillMax(s) || p.max }; }).filter((s) => s.rank != null && s.max);
    const bar = (s) => `<div class="skills"><div class="skill"><div class="skt"><span>${esc(s.name)} skill</span><b>${s.rank}<span class="dim"> / ${s.max}</span></b></div><div class="bar"><i style="width:${(100 * s.rank) / s.max}%"></i></div></div></div>`;
    const others = (but) => { const o = ranked.filter((s) => s.name !== but); return o.length ? `<p class="meta">Other skills: ${o.map((s) => `${esc(s.name)} ${s.rank}/${s.max}`).join(' · ')}</p>` : ''; };
    let h = '';
    if (!profs.length) return '<div class="empty">Open each profession window once in game, then Sync.</div>' + others(null);
    const p = profs.find((x) => x.name === STATE.prof) || profs[0];
    const mine = ranked.find((s) => s.name === p.name);
    // one selector (in the page header), then the selected profession's own skill bar
    h += `<div class="seg">${profs.map((x) => `<button data-prof="${esc(x.name)}" class="${x === p ? 'on' : ''}">${PROF_ICON[x.name] ? `<img src="${ICON_URL}${PROF_ICON[x.name]}.jpg" alt="">` : ''}${esc(x.name)} <span class="n">${arr(x.recipes).length}</span></button>`).join('')}</div>` + (mine ? bar(mine) : '');
    const q = (STATE.recFilter || '').toLowerCase().trim();
    const flt = STATE.recF || 'all', sort = STATE.recSort || 'profit';
    const all = arr(p.recipes).map((r) => ({ r, cp: craftProfit(r), sec: recipeSection(r) }));
    // a profit is known only when every reagent has a price (missing = reagents with none): the rest
    // never count as making a profit and sort after every known one (#10)
    const known = (x) => x.cp && !x.cp.missing;
    const counts = { all: all.length, profit: all.filter((x) => known(x) && x.cp.profit > 0).length, skill: all.filter((x) => x.r.difficulty != null && x.r.difficulty < 3).length };
    const FILTERS = [['all', 'All'], ['profit', 'Makes a profit'], ['skill', 'Gives skill-ups']];
    h += `<div class="toolbar"><input class="search" id="recsearch" placeholder="Search ${esc(p.name)} recipes or reagents" value="${esc(STATE.recFilter || '')}">
      <div class="chips">${FILTERS.map(([k, l]) => `<button data-recf="${k}" class="${flt === k ? 'on' : ''}">${l} <span>${counts[k]}</span></button>`).join('')}</div>
      <div class="sortby"><span class="dim small">Sort</span>${[['profit', 'Profit'], ['name', 'Name']].map(([k, l]) => `<button data-recsort="${k}" class="${sort === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    const pcds = cooldowns(p.name);
    if (pcds.length) h += cdList(pcds, false);
    const reagName = (id) => { const it = byId(id), g = gdItem(id); return ((it && it.name) || (g && g[0]) || '').toLowerCase(); };
    let rows = all.filter((x) => {
      if (flt === 'profit' && !(known(x) && x.cp.profit > 0)) return false;
      if (flt === 'skill' && !(x.r.difficulty != null && x.r.difficulty < 3)) return false;
      return !q || (x.r.name || '').toLowerCase().includes(q) || x.sec.toLowerCase().includes(q) || arr(x.r.reagents).some((g) => reagName(g.id).includes(q));
    });
    if (!rows.length) return h + `<div class="empty">No ${esc(p.name)} recipes match. Clear the search or pick another filter.</div>`;
    const byProfit = (a, b) => (known(b) ? b.cp.profit : -1e12) - (known(a) ? a.cp.profit : -1e12) || (a.r.name || '').localeCompare(b.r.name || '');
    rows.sort(sort === 'name' ? (a, b) => (a.r.name || '').localeCompare(b.r.name || '') : byProfit);
    // sections in the order of their best recipe
    const secs = [];
    rows.forEach((x) => { let g = secs.find((y) => y.name === x.sec); if (!g) secs.push((g = { name: x.sec, rows: [] })); g.rows.push(x); });
    if (sort === 'name') secs.sort((a, b) => a.name.localeCompare(b.name));
    const cell = (v, cls) => `<div class="c-num ${cls || ''}">${v == null ? '<span class="dim">–</span>' : v}</div>`;
    const lacks = (r) => arr(r.tools).filter((t) => t && !t.met).map((t) => t.name);   // a tool or place you don't have (#145)
    h += `<div class="table recipes"><div class="thead"><div>Recipe</div><div>Reagents</div><div class="c-num">Cost</div><div class="c-num">Sells for</div><div class="c-num">Profit</div></div>`;
    secs.forEach((sg) => {
      h += `<div class="tsec">${esc(sg.name)} <span>${sg.rows.length}</span></div>`;
      sg.rows.forEach(({ r, cp }) => {
        const out = r.output && byId(r.output);
        const reag = arr(r.reagents).map((g) => `<span class="rg">${anyItemIcon(g.id, { size: 'xs' })}<span>${g.need > 1 ? g.need + '×' : ''}</span></span>`).join('');
        const d = DIFF[r.difficulty];
        const name = out ? itemName$(out.key) : r.output && gdItem(r.output) ? `<span class="q${gdItem(r.output)[1]}" data-tip="${esc(JSON.stringify(gdTip(r.output)))}">${esc(r.name)}</span>` : esc(r.name);
        h += `<div class="tr" data-tip="${esc(JSON.stringify([{ l: r.name, lc: 'ffffff' }]))}" data-reagents="${esc(JSON.stringify(reagentLines(r, cp)))}">
          <div class="c-main">${out ? itemIcon(out.key, { size: 'sm' }) : r.output && gdItem(r.output) ? anyItemIcon(r.output, { size: 'sm' }) : icon(r.icon, { size: 'sm' })}<div class="grow"><div class="nm">${name}</div>${d ? `<div class="sub"><span class="diff ${d[0]}"></span>${d[1]}</div>` : ''}${lacks(r).length ? `<div class="sub neg">Needs ${esc(lacks(r).join(', '))}</div>` : ''}</div></div>
          <div class="c-reag">${reag}</div>
          ${cell(cp && !cp.missing ? money(cp.cost, { short: true }) : null)}${cell(cp ? money(cp.value, { short: true }) : null)}
          ${cell(cp && !cp.missing ? `<span class="${cp.profit >= 0 ? 'pos' : 'neg'}">${cp.profit >= 0 ? '+' : ''}${money(cp.profit, { short: true })}</span>` : null)}
        </div>`;
      });
    });
    h += `</div>${others(p.name)}<p class="foot-note">${esc(p.name)} recipes ${savedPill(p.taken, 14 * 24 * HOUR)} · Cost = reagents at your AH scan median (vendor reagents at 4× their sell price). Sells for = AH median minus the 5% cut. A dash means no AH price yet.</p>`;
    return h;
  };

  // ------------------------------------------------------------ reputation
  V.rep = function () {
    const reps = arr((CH.snap || {}).reputation);
    if (!reps.length) return '<div class="empty">Not saved yet.</div>';
    // Groups in game order, then split into two columns of about equal height.
    const groups = [];
    reps.forEach((r) => {
      if (r.isHeader && !r.isHeaderWithRep) { groups.push({ name: r.name, rows: [] }); return; }
      if (!groups.length) groups.push({ name: '', rows: [] });
      const lo = r.currentReactionThreshold || 0, hi = r.nextReactionThreshold || 1, v = r.currentStanding || 0;
      const pct = hi > lo ? Math.min(100, Math.max(0, (100 * (v - lo)) / (hi - lo))) : 100;
      const st = r.reaction || 4;
      groups[groups.length - 1].rows.push(`<div class="rep"><span class="rn">${esc(r.name)}</span><div class="bar"><i style="width:${pct}%;background:${STANDING_COLOR[st]}"></i></div><span class="rv"><b style="color:${STANDING_COLOR[st]}">${STANDING[st] || ''}</b>${hi > lo ? ` <span class="dim">${(v - lo).toLocaleString()} / ${(hi - lo).toLocaleString()}</span>` : ''}</span></div>`);
    });
    const live = groups.filter((g) => g.rows.length);
    const weight = (g) => g.rows.length + 2;
    const total = live.reduce((a, g) => a + weight(g), 0);
    const cols = [[], []];
    let acc = 0;
    live.forEach((g) => { (acc < total / 2 ? cols[0] : cols[1]).push(g); acc += weight(g); });
    const grp = (g) => `<div class="grp">${g.name ? `<h3>${esc(g.name)}</h3>` : ''}<div class="panel reps">${g.rows.join('')}</div></div>`;
    return `<div class="grid2">${cols.map((c) => `<section>${c.map(grp).join('')}</section>`).join('')}</div>`;
  };

  // ------------------------------------------------------------ auction
  function spark(vals) {
    const v = vals.slice(-20), lo = Math.min(...v), hi = Math.max(...v), w = 60, hgt = 18;
    const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(hgt - 2 - ((x - lo) / (hi - lo || 1)) * (hgt - 4)).toFixed(1)}`).join(' ');
    return `<svg class="spark" width="${w}" height="${hgt}"><polyline points="${pts}" fill="none" stroke="#8fd3ff" stroke-width="1.5"/></svg>`;
  }
  // Disenchant outcomes by item level: data/rules.js (GAMERULES.disenchant, with its source)
  // Materials match prices by item id (rules.js disenchant.ids). Once you have disenchanted enough items of a kind
  // (green weapon / green armor / blue / purple) in one item level band, what they really gave replaces the table
  // there (#21): every character of the save counts, since what an item gives is the game's rule, not yours.
  const DE = (window.GAMERULES || {}).disenchant || {};
  const deTable = (it) => (it.q === 2 ? (it.class === 2 ? DE.weapon : DE.armor) : it.q === 3 ? DE.rare : it.q === 4 ? DE.epic : null);
  let DE_SEEN = null;
  // ---------------------------------------------------------------- where things are inside instances (#108)
  // No source places anything inside Forever's dungeons, so this is what your own visits recorded, all characters
  // and computers: the addon's "place" entries (a creature seen, an NPC or object talked to or looted, each with
  // the sub-area the game named), boss kills and quest items looted, by instance and sub-area. Each thing with how
  // often it was seen there and when last. Instances whose sub-areas the game doesn't name (Dire Maul) have none.
  let PLACES = null;
  function placesSeen() {
    const n = Object.values((DB && DB.chars) || {}).reduce((a, c) => a + arr(c && c.journal).length, 0);
    if (PLACES && PLACES.db === DB && PLACES.n === n) return PLACES.by;
    const objName = {};
    Object.values((GD && GD.src) || {}).forEach((rows) => arr(rows).forEach((r) => { if (r && r[0] === 'object' && r[2] && r[1]) objName[r[2]] = r[1]; }));
    // quest items count only where they were looted inside an instance: a zone where a run started, a boss died or
    // the addon noted a place (it notes places in party and raid instances only); loot is logged everywhere
    const inst = new Set();
    Object.values((DB && DB.chars) || {}).forEach((c) => arr(c && c.journal).forEach((e) => {
      if (e && e.zone && (e.e === 'place' || e.e === 'boss' || e.e === 'runStart')) inst.add(e.zone);
    }));
    // each character's journal is already merged across computers (one entry once), so every entry counts
    const by = {};
    const add = (e, list, id, name) => {
      if (!name && !id) return;
      const z = (by[e.zone] = by[e.zone] || {}), s = (z[e.sub] = z[e.sub] || { sub: e.sub, bosses: {}, npcs: {}, objects: {}, items: {}, last: 0 });
      const key = id || name, x = (s[list][key] = s[list][key] || { id: id || null, name: name || null, n: 0, last: 0 });
      if (!x.name && name) x.name = name;
      x.n++; x.last = Math.max(x.last, e.t || 0); s.last = Math.max(s.last, e.t || 0);
    };
    Object.values((DB && DB.chars) || {}).forEach((c) => arr(c && c.journal).forEach((e) => {
      if (!e || !e.zone || !e.sub || e.sub === e.zone) return;
      if (e.e === 'place' && e.kind === 'npc') add(e, 'npcs', e.id, e.name || (GD && GD.npcs[e.id] || [])[0]);
      else if (e.e === 'place' && e.kind === 'object') add(e, 'objects', e.id, e.name || objName[e.id]);   // a looted object the pack doesn't name: id only
      else if (e.e === 'boss' && e.name) add(e, 'bosses', null, e.name);
      else if (e.e === 'loot' && e.item && inst.has(e.zone)) {
        const id = Number(String(e.item).replace(/^item:/, '').split(':')[0]), it = GD && GD.items[id];
        if (it && it[9] === 12) add(e, 'items', id, it[0]);   // quest items: where an objective's item was found
      }
    }));
    const out = {};
    Object.entries(by).forEach(([zone, subs]) => {
      out[zone] = Object.values(subs).map((s) => ({ sub: s.sub, last: s.last,
        bosses: Object.values(s.bosses).map((x) => x.name), npcs: Object.values(s.npcs), objects: Object.values(s.objects), items: Object.values(s.items) }))
        .sort((a, b) => a.sub.localeCompare(b.sub));
    });
    PLACES = { db: DB, n, by: out };
    return out;
  }
  function deMeasured() {
    // a new save, or a disenchant added to any character's list
    const n = Object.values((DB && DB.chars) || {}).reduce((a, c) => a + arr(c && c.deResults).length, 0);
    if (DE_SEEN && DE_SEEN.db === DB && DE_SEEN.n === n) return DE_SEEN.by;
    const by = {}, seen = new Set();
    Object.values((DB && DB.chars) || {}).forEach((c) => arr(c && c.deResults).forEach((d) => {
      if (!d || !d.ilvl || d.q == null || !arr(d.out).length) return;
      const k = JSON.stringify([d.t, d.item]);
      if (seen.has(k)) return;
      seen.add(k);
      const t = deTable({ q: d.q, class: d.class, ilvl: d.ilvl }), i = t ? t.findIndex((r) => d.ilvl >= r[0] && d.ilvl <= r[1]) : -1;
      if (i < 0) return;
      const band = [d.q, d.q === 2 ? (d.class === 2 ? 'w' : 'a') : '', i].join(':');
      (by[band] = by[band] || []).push(d);
    }));
    DE_SEEN = { db: DB, n, by };
    return by;
  }
  function deOutcome(it) {
    const t = deTable(it);
    const i = t ? t.findIndex((r) => it.ilvl >= r[0] && it.ilvl <= r[1]) : -1;
    if (i < 0) return null;
    const row = t[i];
    const obs = deMeasured()[[it.q, it.q === 2 ? (it.class === 2 ? 'w' : 'a') : '', i].join(':')] || [];
    let value = 0;
    const missing = [];
    if (obs.length >= (DE.minMeasured || 10)) {
      // your own: per material, the share of disenchants that gave it and the counts it came in
      const per = {};
      obs.forEach((d) => {
        const got = {};
        arr(d.out).forEach((o) => { const id = o.id || idOfKey(o.item); if (id) got[id] = (got[id] || 0) + (o.count || 1); });
        Object.entries(got).forEach(([id, n]) => { const m = per[id] || (per[id] = { id: Number(id), times: 0, total: 0, lo: n, hi: n }); m.times++; m.total += n; m.lo = Math.min(m.lo, n); m.hi = Math.max(m.hi, n); });
      });
      const mats = Object.values(per).map((m) => {
        const price = planPrice(m.id), name = anyItemName(m.id);
        if (price) value += (m.total / obs.length) * price; else missing.push(name);
        return { name, id: m.id, ch: +(m.times / obs.length).toFixed(3), lo: m.lo, hi: m.hi, price: price || null };
      });
      return { value: Math.round(value), mats, missing, from: 'measured', n: obs.length, label: `your ${obs.length} disenchants of this kind` };
    }
    const mats = row[2].map(([name, ch, lo, hi]) => {
      const id = (DE.ids || {})[name] || null, price = id ? planPrice(id) : null;
      if (price) value += ch * (lo + hi) / 2 * price; else missing.push(name);
      return { name, ch, lo, hi, id, price: price || null };
    });
    return { value: Math.round(value), mats, missing, from: 'table', n: obs.length, label: `Classic disenchant table${obs.length ? ` (${obs.length} of your own so far; ${DE.minMeasured || 10} replace it)` : ''}` };
  }
  // items you wear or keep in an Equipment Manager set are never suggested
  function gearIds() {
    const ids = new Set();
    arr((CH.snap || {}).equipped).forEach((e) => { const m = e && /item:(\d+)/.exec(e.item || e.link || ''); if (m) ids.add(Number(m[1])); });
    arr((CH.snap || {}).gearSets).forEach((g) => arr(g.items).forEach((x) => x && x.id > 0 && ids.add(x.id)));
    return ids;
  }
  // One AH letter, one record. The addon saves a letter once per computer (same item, price and hour), and
  // works out when it was sent from the days it has left, so the PC and the Mac reading the same letter
  // save it a few seconds apart; such a pair from two computers counts once. Older versions also saved a
  // sale a second time after the gold was taken (net 0).
  const sameLetter = (x, y) => y.item === x.item && y.price === x.price && (y.count || 1) === (x.count || 1) && Math.abs(y.t - x.t) < 3600;
  function oneLetterEach(list, isLegacyCopy) {
    const kept = [];
    let dropped = 0;
    arr(list).filter(Boolean).slice().sort((a, b) => a.t - b.t).forEach((x, _, all) => {
      if ((isLegacyCopy && isLegacyCopy(x, all)) || kept.some((y) => (y.dev || '') !== (x.dev || '') && sameLetter(x, y))) dropped++;
      else kept.push(x);
    });
    return { list: kept, dropped };
  }
  const salesInfo = (ah) => oneLetterEach(ah.sales, (x, all) => x.net === 0 && all.some((y) => y !== x && y.item === x.item && y.price === x.price && Math.abs(y.t - x.t) < 7200));
  const salesOf = (ah) => salesInfo(ah).list;
  const buysInfo = (ah) => oneLetterEach(ah.buys);

  // Flips: AH purchases matched to later sales of the same item, unit by unit, oldest purchase first.
  // Buys and sales carry the stack size (count) from the AH letter; older records without one count as a
  // single unit. Deposit comes back when an auction sells, so profit = sale price - AH cut - what you paid.
  // A purchase you used yourself can be set aside ("Used, not a flip"), kept in this browser.
  const usedKey = () => 'cc.flips.used.' + (((CH.snap || {}).character || {}).name || '');
  const buyId = (b) => `${b.t}|${b.item}|${b.price}`;
  const usedSet = () => { try { return new Set(JSON.parse(localStorage.getItem(usedKey()) || '[]')); } catch (e) { return new Set(); } };
  // your trading rules, planned sell prices and paper trades (#117): per character, synced between your computers
  const tradeKey = (k) => 'cc.trade.' + k + '.' + (((CH.snap || {}).character || {}).name || '');
  const tradeGet = (k, dflt) => { try { const v = JSON.parse(localStorage.getItem(tradeKey(k)) || 'null'); return v == null ? dflt : v; } catch (e) { return dflt; } };
  const tradeSet = (k, v) => localStorage.setItem(tradeKey(k), JSON.stringify(v));
  function flipsOf(ah) {
    const used = usedSet();
    const buys = buysInfo(ah).list.filter((b) => b.item && !used.has(buyId(b)))
      .map((b) => ({ b, left: b.count || 1, unit: (b.price || 0) / (b.count || 1) }));
    const done = [];
    salesOf(ah).slice().sort((a, b) => a.t - b.t).forEach((x) => {
      const n = x.count || 1, unit = (x.price || 0) / n, cutU = (x.cut || 0) / n, depU = (x.deposit || 0) / n;
      let need = n;
      for (const lot of buys) {
        if (!need) break;
        if (lot.b.item !== x.item || lot.b.t > x.t || !lot.left) continue;
        const k = Math.min(need, lot.left);
        lot.left -= k; need -= k;
        const paid = Math.round(lot.unit * k), price = Math.round(unit * k), cut = Math.round(cutU * k);
        done.push({ item: x.item, units: k, bought: lot.b.t, sold: x.t, paid, price, cut, deposit: Math.round(depU * k), profit: price - cut - paid });
      }
    });
    // what is left of each purchase; listed if one of your auctions has that item (price per unit)
    const listed = {};
    arr(ah.owned && ah.owned.list).forEach((a) => { const nm = anyItemName(a.id); listed[nm] = (a.buyout || 0) / (a.qty || 1); });
    const open = buys.filter((l) => l.left > 0).map((l) => {
      const u = listed[l.b.item];
      return { id: buyId(l.b), item: l.b.item, t: l.b.t, units: l.left, paid: Math.round(l.unit * l.left), listedAt: u != null ? Math.round(u * l.left) : null };
    });
    const sum = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
    const tied = open.filter((o) => o.listedAt != null);
    return { done: done.reverse(), open: open.reverse(), set: used.size, totals: { flips: done.length, units: sum(done, 'units'), paid: sum(done, 'paid'), sold: sum(done, 'price'), cut: sum(done, 'cut'), profit: sum(done, 'profit'),
      unsold: open.length, listed: tied.length, tiedUp: sum(tied, 'paid'), notListed: open.length - tied.length, setAside: used.size } };
  }

  // Your own sell-through (#116): what you posted against what then sold, per item, unit by unit, oldest post first.
  // A post is settled once it sold or its longest auction time (48 h) has passed; until then it is pending and
  // left out of the share. Posts carry the item and stack size from the game's post call; sales come from the
  // "Auction successful" letters (salesOf), matched by item name. What didn't sell: the game's own chat lines
  // ("Your auction of X has expired", "...cancelled"), which the addon keeps in the Journal (ahExpired, ahRemoved),
  // counted per auction since the first post.
  const SELL_WINDOW = 48 * 3600;
  function sellThrough(ah, now, journal) {
    now = now || Math.floor(Date.now() / 1000);
    journal = journal || (CH && CH.journal);
    const nameOfPost = (p) => (p.item && ITEMS[p.item] && ITEMS[p.item].name) || (p.id ? anyItemName(p.id, null) : null) || p.name || null;
    const lots = arr(ah.posts).filter((p) => p && p.t).map((p) => ({ name: nameOfPost(p), t: p.t, left: p.qty || 1, qty: p.qty || 1, unit: p.unit || 0, sold: 0, hours: [] }))
      .filter((l) => l.name).sort((a, b) => a.t - b.t);
    salesOf(ah).slice().sort((a, b) => a.t - b.t).forEach((x) => {
      let need = x.count || 1;
      for (const l of lots) {
        if (!need) break;
        if (l.name !== x.item || l.t > x.t || !l.left || x.t - l.t > SELL_WINDOW) continue;
        const k = Math.min(need, l.left);
        l.left -= k; l.sold += k; need -= k;
        for (let i = 0; i < k; i++) l.hours.push((x.t - l.t) / 3600);
      }
    });
    const med = (xs) => { if (!xs.length) return null; const v = xs.slice().sort((a, b) => a - b), m = v.length >> 1; return +(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2).toFixed(1); };
    // auctions that ended unsold, per item: the game's chat message ("Your auction of X has expired": one auction, its
    // stack not said, so 1 unit) and the mail the auction house returns it in (journal receive with mail.from expired /
    // cancelled, its units, #184). One auction can give both and either can be missing (the chat message isn't always
    // sent), so per item and kind the source with more units stands; each of its returns goes to a post of that item
    // made before it with units left, oldest first among those made in the 48 h before it, then older ones (a post
    // still inside its 48 h too: a return settles it). A return no
    // recorded post explains (posted before the oldest kept post) isn't counted.
    const since = lots.length ? lots[0].t : null, chat = {}, mail = {};
    const add = (m, name, k, t, n) => { const r = m[name] || (m[name] = { expired: [], cancelled: [] }); r[k].push({ t, n }); };
    const units = (xs) => xs.reduce((a, x) => a + x.n, 0);
    // named as a post is (nameOfPost: the saved item's name, else the pack's by id), so the two match
    const linkName = (e) => { const id = Number((/^item:(\d+)/.exec(e.item || '') || /item:(\d+)/.exec(e.link || '') || [])[1]) || null;
      return (e.item && ITEMS[e.item] && ITEMS[e.item].name) || (id ? anyItemName(id, null) : null) || ((/\[(.+?)\]/.exec(e.link || '') || [])[1]) || null; };
    arr(journal).forEach((e) => {
      if (!e || !since || e.t < since) return;
      if (e.e === 'ahExpired' || e.e === 'ahRemoved') { if (e.name) add(chat, e.name, e.e === 'ahExpired' ? 'expired' : 'cancelled', e.t, 1); return; }
      const from = e.e === 'receive' && e.mail && e.mail.from;
      if (from === 'expired' || from === 'cancelled') { const n = linkName(e); if (n) add(mail, n, from, e.t, e.count || 1); }
    });
    const ended = {}, endedTot = { expired: 0, cancelled: 0 };
    new Set(Object.keys(chat).concat(Object.keys(mail))).forEach((name) => {
      ended[name] = { expired: 0, cancelled: 0 };
      ['expired', 'cancelled'].forEach((k) => {
        const c = (chat[name] || {})[k] || [], m = (mail[name] || {})[k] || [];
        (units(m) >= units(c) ? m : c).slice().sort((a, b) => a.t - b.t).forEach((x) => {
          let n = x.n;
          // posts that could still have been listed then (within 48 h) first, then older ones: mail can be taken days late
          const mine = lots.filter((l) => l.name === name && l.t <= x.t);
          for (const l of mine.filter((l) => x.t - l.t <= SELL_WINDOW).concat(mine.filter((l) => x.t - l.t > SELL_WINDOW))) {
            if (!n) break;
            if (!l.left) continue;
            const k2 = Math.min(n, l.left);
            l.left -= k2; l.back = (l.back || 0) + k2; n -= k2;
            ended[name][k] += k2; endedTot[k] += k2;
          }
        });
      });
    });
    // units of a settled post with no sale and no return have no recorded outcome (a gap in the record): unknown,
    // never counted as not sold (#184)
    const by = {};
    const tot = { posts: 0, units: 0, sold: 0, pending: 0, unknown: 0, hours: [], worth10g: { units: 0, sold: 0, unknown: 0 } };
    lots.forEach((l) => {
      const settled = l.left === 0 || now - l.t > SELL_WINDOW;
      const r = by[l.name] || (by[l.name] = { item: l.name, posts: 0, units: 0, sold: 0, pending: 0, unknown: 0, hours: [], lastPost: 0, unit: 0 });
      r.lastPost = Math.max(r.lastPost, l.t); if (l.t === r.lastPost) r.unit = l.unit;
      if (!settled) { r.pending += l.left; tot.pending += l.left; const done = l.sold + (l.back || 0); r.sold += l.sold; r.hours.push(...l.hours); tot.sold += l.sold; tot.units += done; r.units += done; tot.hours.push(...l.hours); return; }
      const unknown = l.left;
      r.posts++; r.units += l.qty; r.sold += l.sold; r.unknown += unknown; r.hours.push(...l.hours);
      tot.posts++; tot.units += l.qty; tot.sold += l.sold; tot.unknown += unknown; tot.hours.push(...l.hours);
      if (l.unit >= 100000) { tot.worth10g.units += l.qty; tot.worth10g.sold += l.sold; tot.worth10g.unknown += unknown; }
    });
    // share: sold of the units whose outcome is known (sold, or returned expired or cancelled); unknown ones are left out
    const share = (a, b) => (b ? +(a / b).toFixed(2) : null);
    const items = Object.values(by).map((r) => ({ item: r.item, posted: r.units, sold: r.sold, pending: r.pending, unknown: r.unknown, known: r.units - r.unknown,
      share: share(r.sold, r.units - r.unknown), medianHours: med(r.hours),
      expired: (ended[r.item] || {}).expired || 0, cancelled: (ended[r.item] || {}).cancelled || 0, lastPost: r.lastPost, unit: r.unit }))
      .sort((a, b) => b.posted - a.posted || b.lastPost - a.lastPost);
    return { since, windowHours: SELL_WINDOW / 3600,
      totals: { posted: tot.units, sold: tot.sold, pending: tot.pending, unknown: tot.unknown, known: tot.units - tot.unknown, share: share(tot.sold, tot.units - tot.unknown), medianHours: med(tot.hours),
        expired: endedTot.expired, cancelled: endedTot.cancelled,
        worth10g: { posted: tot.worth10g.units, sold: tot.worth10g.sold, unknown: tot.worth10g.unknown, share: share(tot.worth10g.sold, tot.worth10g.units - tot.worth10g.unknown) } }, items };
  }
  function sellThroughView(ah) {
    const S = sellThrough(ah), T = S.totals;
    if (!S.items.length) return '';
    const pct = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
    let h = `<h2>Sell-through</h2><p class="meta">Of ${T.posted} units you posted (since ${fmtTime(S.since)}), ${T.sold} sold within ${S.windowHours} h: ${pct(T.share)}${T.medianHours != null ? `, typically ${T.medianHours} h after posting` : ''}${T.worth10g.posted ? ` · posted at 10g or more each: ${T.worth10g.sold} of ${T.worth10g.posted} sold (${pct(T.worth10g.share)})` : ''}${T.pending ? ` · ${T.pending} still listed, not counted yet` : ''}${T.expired || T.cancelled ? ` · auctions ended unsold: ${T.expired} expired, ${T.cancelled} cancelled` : ''}${T.unknown ? ` · ${T.unknown} with no recorded outcome (no sale, no return mail): left out of the share` : ''}</p>`;
    h += `<div class="table sellthru"><div class="thead"><div>Item</div><div class="c-num">Posted</div><div class="c-num">Sold</div><div class="c-num">Share</div><div class="c-num">Hours to sell</div></div>`;
    S.items.slice(0, 40).forEach((r) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(r.item)}</div><div class="sub">last posted ${fmtTime(r.lastPost)} at ${money(r.unit)} each${r.pending ? ` · ${r.pending} still listed` : ''}${r.expired ? ` · ${r.expired} expired` : ''}${r.cancelled ? ` · ${r.cancelled} cancelled` : ''}${r.unknown ? ` · ${r.unknown} outcome unknown` : ''}</div></div><div class="c-num">${r.posted}</div><div class="c-num">${r.sold}</div><div class="c-num">${pct(r.share)}</div><div class="c-num dim">${r.medianHours == null ? '–' : r.medianHours}</div></div>`));
    h += '</div><p class="meta">A post counts once it sold or 48 hours (the longest auction) have passed. Expired and cancelled come from the game\'s own messages and the mail the auction house returns. Share is sold out of the units whose outcome is known: one with no sale and no return in the record is unknown and left out.</p>';
    return h;
  }

  // The buy list (#115): what is worth buying on your AH after a full scan, each with its evidence. The rules and
  // their backtests live in js/market.js; this hands it your prices, the pack's vendor prices and your skills.
  // kept per scan, character and Enchanting rank: the backtests read every item's history
  let BUY_CACHE = null;
  function buyListOf(ah, now) {
    if (!window.CCMarket) return null;
    const adv = window.CC && CC.advice, ench = adv && adv.skill ? adv.skill('Enchanting') : 0;
    const key = [(ah.lastScan || {}).t, ench, arr(ah.posts).length, arr(ah.sales).length, arr(CH && CH.journal).length].join('|');
    if (BUY_CACHE && BUY_CACHE.ch === CH && BUY_CACHE.prices === ah.prices && BUY_CACHE.key === key) return BUY_CACHE.out;
    const share = {};
    arr(sellThrough(ah, now).items).forEach((r) => { if (r.known >= 3) share[r.item] = r.share; });
    const out = window.CCMarket.buyList({
      prices: ah.prices || {}, lastScan: ah.lastScan, cut: 0.05, now,
      vendorBuy: vendorPrice,
      vendorSell: (id) => { const g = gdItem(id); return g && g[6] > 0 ? g[6] : null; },
      item: (id) => { const g = gdItem(id); return g ? { name: g[0], q: g[1], ilvl: g[2], bind: g[7], cls: g[9] } : null; },
      // only what you can disenchant now: Enchanting at the skill the item needs
      deValue: (it) => { if (!ench || !adv.deSkill || ench < adv.deSkill(it)) return null; return deOutcome({ q: it.q, ilvl: it.ilvl, class: it.cls }); },
      hasEnchanting: ench > 0,
      sellShare: (name) => (share[name] == null ? null : share[name]),
    });
    BUY_CACHE = { ch: CH, prices: ah.prices, key, out };
    return out;
  }
  // open positions, paper trades and flip profit per week (#117): the engines are in js/market.js
  function lowestByName(ah) {
    const ids = {};
    Object.entries(ah.prices || {}).forEach(([k, p]) => { if (p && p.id && p.name && !k.includes(':') && ids[p.name] == null) ids[p.name] = p.id; });
    return (name) => (ids[name] != null ? priceOf(ids[name]) : null);
  }
  function positionsOf(ah, now) {
    if (!window.CCMarket) return null;
    return window.CCMarket.positions({ open: flipsOf(ah).open, now: now || Math.floor(Date.now() / 1000), cut: 0.05, lowestOf: lowestByName(ah),
      plans: tradeGet('plans', {}), rules: tradeGet('rules', {}), gold: (((CH.snap || {}).character || {}).money) != null ? CH.snap.character.money : null });
  }
  const paperOf = (ah) => (window.CCMarket ? window.CCMarket.paper(tradeGet('paper', []), ah.prices, 0.05) : null);
  const weeklyOf = (ah) => (window.CCMarket ? window.CCMarket.weekly(flipsOf(ah).done) : []);
  function positionsView(ah) {
    const P = positionsOf(ah);
    if (!P) return '';
    const T = P.totals, R = P.rules;
    const pct = (x) => (x == null ? '–' : (Math.round(x * 1000) / 10) + '%');
    const sign = (v) => (v == null ? '<span class="dim">–</span>' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${v < 0 ? '−' : ''}${money(Math.abs(v))}</span>`);
    const inp = (k, label, unit) => `<label class="dim small">${label} <input type="number" min="1" step="1" class="field num-in" data-traderule="${k}" value="${R[k]}"> ${unit}</label>`;
    let h = `<h2>Open positions</h2><div class="toolbar">${inp('holdDays', 'Sell after', 'days')} ${inp('stopPct', 'or when the lowest is', '% under what you paid')} ${inp('capItem', 'Warn above', '% of your gold in one item')} ${inp('capTotal', 'or', '% in all')}</div>`;
    if (!P.rows.length) h += '<div class="empty">No open flips: everything you bought on the AH has sold or is set aside as used.</div>';
    else {
      h += `<p class="meta">${P.rows.length} open · ${money(T.capital)} paid${T.unrealised != null ? ` · ${sign(T.unrealised)} if the ${T.priced} with a price sold at today's lowest after the cut` : ''}${T.gold != null ? ` · ${pct(T.totalShare)} of the ${money(T.gold)} you carry${T.largest ? `; largest ${esc(T.largest.item)} ${pct(T.largest.share)}` : ''}` : ''}</p>`;
      if (T.overTotal) h += `<p class="warn">More than ${R.capTotal}% of your gold is in open flips.</p>`;
      if (T.overItem.length) h += `<p class="warn">Over ${R.capItem}% of your gold in one item: ${T.overItem.map(esc).join(', ')}.</p>`;
      const FLAG = { sell: '<span class="neg">Sell at market now</span>', target: '<span class="pos">At your price: sell</span>', hold: '<span class="dim">Hold</span>' };
      h += '<div class="table positions"><div class="thead"><div>Item</div><div>Now</div><div class="c-num">Paid each</div><div class="c-num">Lowest</div><div class="c-num">If sold now</div><div class="c-num">Plan to sell at (g)</div></div>';
      P.rows.forEach((r) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(r.item)}${r.units > 1 ? ` <span class="dim">×${r.units}</span>` : ''}</div><div class="sub">bought ${fmtTime(r.t)} · ${esc(r.why)}</div></div><div>${FLAG[r.flag]}</div><div class="c-num">${money(r.unit)}</div><div class="c-num">${r.lowest != null ? money(r.lowest) : '<span class="dim">–</span>'}</div><div class="c-num">${sign(r.unrealised)}</div><div class="c-num"><input type="number" min="0" step="0.01" class="field num-in" data-flipplan="${esc(r.id)}" value="${r.target ? (r.target / 10000).toFixed(2) : ''}" placeholder="–"></div></div>`));
      h += '</div>';
    }
    const W = weeklyOf(ah);
    if (W.length) {
      h += '<h2>Flip profit per week</h2><div class="table weekly"><div class="thead"><div>Week of</div><div class="c-num">Flips</div><div class="c-num">Paid</div><div class="c-num">Profit</div></div>';
      W.slice(0, 12).forEach((w) => (h += `<div class="tr"><div class="c-main">${esc(new Date(w.week * 1000).toISOString().slice(0, 10))}</div><div class="c-num">${w.flips}</div><div class="c-num">${money(w.paid)}</div><div class="c-num best">${sign(w.profit)}</div></div>`));
      h += '</div>';
    }
    const B = buyListOf(ah), I = B && B.index;
    if (I && I.prev) {
      h += `<h2>Market index</h2><p class="meta">How the lowest price moved from your full scan ${ago(I.prevEnd)} to the one ${ago(I.scan)}, for every item listed at both, by its price before.</p>`;
      h += '<div class="table mindex"><div class="thead"><div>Price band</div><div class="c-num">Items</div><div class="c-num">Median change</div><div class="c-num">Cheaper</div><div class="c-num">Dearer</div></div>';
      I.bands.forEach((b) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(b.band)}</div>${b.falling ? '<div class="sub neg">falling: buy-list rows here say don\'t hold</div>' : ''}</div><div class="c-num">${b.n}</div><div class="c-num">${b.medianChange == null ? '–' : (b.medianChange > 0 ? '+' : '') + Math.round(b.medianChange * 1000) / 10 + '%'}</div><div class="c-num">${b.cheaper}</div><div class="c-num">${b.dearer}</div></div>`));
      h += '</div><p class="meta">A band is falling when 10 or more items moved, the median is down and 60% or more got cheaper.</p>';
    }
    const PP = paperOf(ah);
    if (PP && PP.trades.length) {
      h += '<h2>Paper trades</h2><p class="meta">Price-rule rows you marked as paper buys on the Buy list, scored like the backtest: bought at that scan\'s lowest, sold at the next full scan\'s lowest after the cut, one unit each.</p>';
      h += '<div class="table paperrules"><div class="thead"><div>Rule</div><div class="c-num">Scored</div><div class="c-num">Waiting</div><div class="c-num">Median return</div><div class="c-num">Paper net, per unit</div></div>';
      PP.rules.forEach((r) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(RULE_WORDS[r.rule] || r.rule)}</div></div><div class="c-num">${r.n}</div><div class="c-num">${r.open}</div><div class="c-num">${r.medianReturn == null ? '–' : (r.medianReturn > 0 ? '+' : '') + Math.round(r.medianReturn * 100) + '%'}</div><div class="c-num">${r.n ? sign(r.net) : '–'}</div></div>`));
      h += '</div>';
    }
    return h;
  }
  const RULE_WORDS = { vendor: 'Sell to a vendor', disenchant: 'Disenchant', resell: 'Buy from a vendor, list it', dip: 'Buy, relist', thin: 'Buy the cheapest, relist' };
  function buyListView(ah) {
    const B = buyListOf(ah);
    if (!B) return '';
    if (!B.scan) return '<div class="empty">No full scan yet: open the AH in game, press <b>Claude scan</b>, then Sync.</div>';
    const pct = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
    const C = B.cadence || {};
    const cadence = C.sellersHidden ? `The game showed who listed ${C.sellers ? `only ${C.sellers.toLocaleString()} of the ${C.listings.toLocaleString()} listings` : 'none of the listings'} in this scan, so a sale can't be told from a seller cancelling: how fast items sell isn't measured.`
      : C.measures ? `How fast items sell is measured from this scan and the one ${C.gapHours} h before it (at least: the further apart, the fewer sales can be seen).`
      : C.gapHours != null ? `How fast items sell needs two full scans less than 12 hours apart (a long auction can run out in that time): your last two were ${C.gapHours} h apart. Scanning 3 or 4 times a day measures it.`
      : 'How fast items sell is measured from two full scans less than 12 hours apart: scan again within 12 hours.';
    let h = `<p class="meta">From your full scan ${ago(B.scan)}. "Lowest" is the cheapest one listed at that scan, per unit; what you make is after the 5% AH cut wherever you sell on the AH. Disenchanting materials are valued at their usual AH price (the scan's median). ${cadence}</p>`;
    h += '<div class="table buyrules"><div class="thead"><div>Rule</div><div>Evidence</div><div class="c-num">Shown</div></div>';
    B.rules.forEach((r) => {
      const bt = r.backtest, ev = bt ? `backtest on your scans: ${bt.n} cases, median ${bt.medianReturn == null ? '–' : (bt.medianReturn >= 0 ? '+' : '') + Math.round(bt.medianReturn * 100) + '%'}, ${pct(bt.winShare)} made money${bt.n < window.CCMarket.MIN_BACKTEST ? ` (needs ${window.CCMarket.MIN_BACKTEST} cases)` : ''}` : r.evidence;
      h += `<div class="tr"><div class="c-main"><div class="nm">${esc(r.name)}</div></div><div class="dim">${esc(ev)}${r.id === 'disenchant' && !r.offered ? ' · needs Enchanting' : ''}</div><div class="c-num">${r.offered ? 'yes' : '<span class="dim">no</span>'}</div></div>`;
    });
    h += '</div>';
    const rows = B.rows.filter((r) => r.offered), paper = new Set(tradeGet('paper', []).map((x) => `${x.t}|${x.id}|${x.rule}`));
    // paper buys are for the price rules (bought and resold on the AH); the others have a fixed buyer or value
    const paperBtn = (r) => (r.rule === 'dip' || r.rule === 'thin' ? ` · <button class="linkbtn" data-paper="${B.scan}|${r.id}|${r.rule}|${r.lowest}">${paper.has(`${B.scan}|${r.id}|${r.rule}`) ? 'Paper buy marked (undo)' : 'Paper buy'}</button>` : '');
    const trial = B.rows.filter((r) => !r.offered && (r.rule === 'dip' || r.rule === 'thin'));
    const trialView = () => {
      if (!trial.length) return '';
      let t = `<div class="table buylist trial"><div class="tsec">Price rules not shown yet: paper trade them <span>${trial.length}</span></div><div class="thead"><div>Item</div><div>Rule</div><div class="c-num">Lowest</div><div class="c-num">Usually</div><div class="c-num">Under by</div></div>`;
      trial.slice().sort((a, b) => a.lowest / a.usual - b.lowest / b.usual).slice(0, 30).forEach((r) => (t += `<div class="tr"><div class="c-main"><div class="nm">${anyItemIcon(r.id, { size: 'sm' })} ${itemLink(r.id)}</div><div class="sub">median lowest of ${r.earlier} earlier scans · ${r.listed} listed${paperBtn(r)}</div></div><div class="dim">${RULE_WORDS[r.rule]}</div><div class="c-num">${money(r.lowest)}</div><div class="c-num">${money(r.usual)}</div><div class="c-num">${Math.round((1 - r.lowest / r.usual) * 100)}%</div></div>`));
      return t + '</div>';
    };
    if (!rows.length) return h + '<div class="empty">Nothing on your AH fits a shown rule at this scan.</div>' + trialView();
    h += '<div class="table buylist"><div class="thead"><div>Item</div><div>Then</div><div class="c-num">Lowest</div><div class="c-num">Buy under</div><div class="c-num">You make</div></div>';
    rows.slice(0, 60).forEach((r) => {
      const why = r.rule === 'vendor' ? `a vendor pays ${money(r.buyUnder + 1)}`
        : r.rule === 'disenchant' ? `disenchants into about ${money(r.deValue)} of materials (${esc(r.label)})`
        : r.rule === 'resell' ? `a vendor sells it for ${money(r.vendorPrice)}; list at ${money(r.relist)}. In ${r.held} of ${r.of} earlier scans the lowest, after the cut, was above the vendor's price`
        : `usually ${money(r.usual)} (median lowest of ${r.earlier} earlier scans)${r.falling ? '; falling lately' : ''}. Buy under is break-even if it sells at that again; you make is the backtest's median return, per unit`;
      h += `<div class="tr"><div class="c-main"><div class="nm">${anyItemIcon(r.id, { size: 'sm' })} ${itemLink(r.id)}</div><div class="sub">${why} · ${r.listed} listed${r.volume ? ` · at least ${r.volume.perDay} sold a day (probable, ${r.volume.sold} in ${r.volume.hours} h of scans)` : ''}${r.sellShare != null ? ` · ${pct(r.sellShare)} of yours sold` : ''}${r.dontHold ? ` · <span class="neg">the ${esc(r.band)} band is falling: sell at the next scan, don't hold</span>` : ''}${paperBtn(r)}</div></div><div class="dim">${RULE_WORDS[r.rule]}</div><div class="c-num">${money(r.lowest)}</div><div class="c-num">${money(r.buyUnder)}</div><div class="c-num best">${money(r.net)}</div></div>`;
    });
    h += '</div>' + trialView() + '<details class="how"><summary>How the buy list works</summary><p>Under the vendor price is certain: a vendor pays a fixed price. Disenchant values are an expected value at your AH prices for the materials: from what your own disenchants of that kind and item level gave once there are 10 of them, else the Classic disenchant table. A vendor sells it for less: how often the lowest price stayed above the vendor\'s, in this item\'s own scans. The two price rules (25% under the usual lowest, few listed far under the rest) are checked against every item\'s scan history: buy at a scan\'s lowest, sell at the next scan\'s lowest after the cut. They are shown only after 30 such cases with a median that made money, and what you make is that median return, not the gap to the usual price. Items with random rolls (of the Owl...) are left out of these two, since one price mixes every roll.</p></details>';
    return h;
  }

  function flipsView(ah) {
    const F = flipsOf(ah), T = F.totals;
    if (!arr(ah.buys).length) return '<div class="empty">No AH purchases recorded yet. A purchase is saved when you open the mailbox with its "Auction won" letter in it.</div>';
    const sign = (v) => `<span class="${v >= 0 ? 'pos' : 'neg'}">${v < 0 ? '−' : ''}${money(Math.abs(v))}</span>`;
    const qty = (n) => (n > 1 ? ` <span class="dim">×${n}</span>` : '');
    let h = `<p class="meta">${T.flips} sold · ${sign(T.profit)} profit after the AH cut · ${T.listed} still listed (${money(T.tiedUp)} tied up) · ${T.notListed} bought, not listed${T.setAside ? ` · ${T.setAside} set aside as used` : ''}</p>`;
    if (F.done.length) {
      h += `<div class="table flips"><div class="thead"><div>Item</div><div class="c-num">Paid</div><div class="c-num">Sold for</div><div class="c-num">AH cut</div><div class="c-num">Deposit</div><div class="c-num">Profit</div></div>`;
      F.done.forEach((r) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(r.item)}${qty(r.units)}</div><div class="sub">bought ${fmtTime(r.bought)} · sold ${fmtTime(r.sold)}</div></div><div class="c-num">${money(r.paid)}</div><div class="c-num">${money(r.price)}</div><div class="c-num dim">${money(r.cut)}</div><div class="c-num dim">${r.deposit ? money(r.deposit) + ' back' : '–'}</div><div class="c-num best">${sign(r.profit)}</div></div>`));
      h += `<div class="tr tsum"><div class="c-main"><div class="nm">Total</div></div><div class="c-num">${money(T.paid)}</div><div class="c-num">${money(T.sold)}</div><div class="c-num dim">${money(T.cut)}</div><div></div><div class="c-num best">${sign(T.profit)}</div></div></div>`;
    }
    if (F.open.length) {
      h += `<div class="table flips open"><div class="tsec">Bought, not sold yet</div><div class="thead"><div>Item</div><div class="c-num">Paid</div><div class="c-num">Listed at</div><div class="c-num">If it sells</div></div>`;
      F.open.forEach((o) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(o.item)}${qty(o.units)}</div><div class="sub">bought ${fmtTime(o.t)} · <button class="linkbtn" data-flipused="${esc(o.id)}">Used, not a flip</button></div></div><div class="c-num">${money(o.paid)}</div><div class="c-num">${o.listedAt != null ? money(o.listedAt) : '<span class="dim">not listed</span>'}</div><div class="c-num">${o.listedAt != null ? sign(Math.round(o.listedAt * 0.95) - o.paid) : '<span class="dim">–</span>'}</div></div>`));
      h += '</div>';
    }
    if (T.setAside) h += `<p class="meta"><button class="linkbtn" data-flipused="">Count the ${T.setAside} set-aside purchase${T.setAside === 1 ? '' : 's'} as flips again</button></p>`;
    const dupB = buysInfo(ah).dropped, dupS = salesInfo(ah).dropped;
    h += `<details class="how"><summary>How flips are counted</summary>
      <p>A flip is something you bought on the AH and later sold there. Purchases come from the "Auction won" letters and sales from the "Auction successful" letters, each with its stack size, once you open the mailbox. Each sale is matched to earlier purchases of the same item, unit by unit, oldest purchase first; a sale with no purchase before it (your own loot or crafts) isn't a flip.</p>
      <p>Profit = what it sold for − the AH's 5% cut − what you paid. The deposit comes back when an auction sells, so it isn't a cost. Two separate purchases of the same item at the same price are both counted. The same letter seen on two computers (or saved twice by an older version) counts once${dupB || dupS ? `: ${[dupB ? `${dupB} purchase${dupB > 1 ? 's' : ''}` : '', dupS ? `${dupS} sale${dupS > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ')} left out as copies` : ''}.</p>
      <p>Something you bought to use rather than resell: press "Used, not a flip" so it stops waiting for a sale.</p></details>`;
    return h;
  }

  V.auction = function () {
    const ah = CH.ah || {};
    const prices = Object.entries(ah.prices || {}).map(([k, p]) => ({ k, p })).sort((a, b) => (b.p.last || 0) - (a.p.last || 0));
    const f = (STATE.ahFilter || '').toLowerCase();
    const ls = ah.lastScan;
    const SECS = [['prices', 'Prices'], ['buy', 'Buy list'], ['positions', 'Positions'], ['sold', 'Sold'], ['flips', 'Flips'], ['mine', 'Your auctions'], ['posted', 'Posted']];
    const sec = SECS.some(([k]) => k === STATE.ahSec) ? STATE.ahSec : 'prices';
    const on = (k) => sec === k;
    let h = `<div class="seg">${SECS.map(([k, l]) => `<button data-ahsec="${k}" class="${sec === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    h += `<div class="toolbar">${on('prices') ? `<input class="search" id="ahsearch" placeholder="Search prices" value="${esc(STATE.ahFilter || '')}">` : ''}<span class="dim small">${prices.length.toLocaleString()} items priced · ${ls ? `last full scan ${ago(ls.t)} (${ls.auctions.toLocaleString()} auctions)` : 'no full scan yet: open the AH and press <b>Claude scan</b>'}</span></div>`;
    const sales = salesOf(ah).slice().reverse();
    if (on('flips')) h += flipsView(ah) + sellThroughView(ah);
    if (on('buy')) h += buyListView(ah);
    if (on('positions')) h += positionsView(ah);
    if (on('sold') && !sales.length) h += '<div class="empty">No sales recorded yet. Sales show up after you take the gold from an AH mail.</div>';
    if (on('sold') && sales.length) {
      const shown = sales.slice(0, 50);
      h += `<p class="meta">${shown.length} sales · ${money(shown.reduce((a, x) => a + (x.net || 0), 0))} after the AH cut</p><div class="table sold"><div class="thead"><div>Item</div><div>Sold</div><div class="c-num">You got</div></div>`;
      shown.forEach((s) => (h += `<div class="tr"><div class="c-main"><div class="nm">${esc(s.item)}</div></div><div class="dim">${fmtTime(s.t)}${s.buyer ? ' · ' + esc(s.buyer) : ''}</div><div class="c-num best">${money(s.net)}</div></div>`));
      h += '</div>';
    }
    const owned = ah.owned && arr(ah.owned.list);
    if (on('mine') && !(owned && owned.length)) h += '<div class="empty">No auctions saved. Open the AH’s Auctions tab in game, then Sync.</div>';
    if (on('mine') && owned && owned.length) {
      h += `<p class="meta">Saved ${ago(ah.owned.taken)}</p><div class="list">`;
      owned.forEach((a) => (h += `<div class="li">${a.item ? itemIcon(a.item, { size: 'sm', count: a.qty }) : anyItemIcon(a.id, { size: 'sm', count: a.qty })}<div class="grow">${a.item ? itemName$(a.item, a.link) : itemLink(a.id)}${a.left ? `<div class="sub">${Math.round(a.left / 60)} min left when saved</div>` : ''}</div><div class="num">${money(a.buyout)}</div></div>`));
      h += '</div>';
    }
    if (!on('prices')) { /* another section is shown */ }
    else if (!prices.length) h += '<div class="empty">Browse the Auction House in game, then Sync.</div>';
    else {
      h += `<div class="table prices"><div class="thead"><div>Item</div><div class="c-num">Listed</div><div>Last seen</div><div>Trend</div><div class="c-num">Lowest</div><div class="c-num">Median</div></div>`;
      prices.filter((x) => !f || anyItemName(x.p.id, x.p.name).toLowerCase().includes(f)).slice(0, 300).forEach(({ p }) => {
        const o = arr(p.obs), it = byId(p.id);
        const pr = priceOf(p.id) || {};
        const hist = o.filter((x) => x.min).map((x) => x.med || x.min);
        const g = !it && gdItem(p.id);
        h += `<div class="tr"><div class="c-main">${it ? itemIcon(it.key, { size: 'xs' }) : anyItemIcon(p.id, { size: 'xs' })}<div class="nm">${it ? itemName$(it.key) : itemLink(p.id, { name: g ? null : p.name })}</div></div>
          <div class="c-num">${pr.none ? '<span class="dim">none</span>' : pr.qty || ''}</div>
          <div class="dim">${ago(p.last)}${hist.length > 1 ? ` · ${hist.length}×` : ''}</div>
          <div>${hist.length > 2 ? spark(hist) : ''}</div>
          <div class="c-num best">${pr.none ? '<span class="dim">–</span>' : money(pr.min)}</div>
          <div class="c-num">${pr.med ? money(pr.med) : '<span class="dim">–</span>'}</div></div>`;
      });
      h += '</div>';
    }
    const posts = arr(ah.posts).slice().reverse().slice(0, 40);
    if (on('posted') && !posts.length) h += '<div class="empty">Nothing posted yet.</div>';
    if (on('posted') && posts.length) {
      h += `<div class="list">`;
      posts.forEach((p) => (h += `<div class="li">${p.item ? itemIcon(p.item, { size: 'sm', count: p.qty }) : ''}<div class="grow">${p.item ? itemName$(p.item, p.link) : esc(p.name || '')}<div class="sub">${fmtTime(p.t)}</div></div><div class="num">${money(p.unit)} each</div></div>`));
      h += '</div>';
    }
    return h;
  };

  // ------------------------------------------------------------ journal
  const EV = {
    loot: (e) => `${itemIcon(e.item, { size: 'xs', count: e.count })} ${itemName$(e.item, e.link)}${e.count > 1 ? ' ×' + e.count : ''}`,
    receive: (e) => EV.loot(e), craft: (e) => 'Made ' + EV.loot(e),
    kill: (e) => `${esc(killName(e.name))}${e.level ? ` <span class="dim">${e.level}${e.class && e.class !== 'normal' ? ' ' + esc(e.class) : ''}</span>` : ''}`,
    money: (e) => `<span class="${e.amount >= 0 ? 'pos' : 'neg'}">${e.amount >= 0 ? '+' : ''}${money(e.amount)}</span> <span class="dim">${esc(e.source)}</span>`,
    xp: (e) => `+${(e.amount || 0).toLocaleString()} XP`, level: (e) => `<b>Level ${e.level}</b>`,
    questAccept: (e) => `Accepted <span class="qname">${esc(e.title || '#' + e.quest)}</span>`, questDone: (e) => `Completed <span class="qname">${esc(e.title || '#' + e.quest)}</span>`,
    questDrop: (e) => `Abandoned quest #${e.quest}`, zone: (e) => `Entered ${esc(e.to)}`, death: () => '<span class="neg">Died</span>', note: (e) => `<i>“${esc(e.text)}”</i>`,
    equip: (e) => (e.item ? `Equipped ${itemIcon(e.item, { size: 'xs' })} ${itemName$(e.item, e.link)}` : `Unequipped ${esc(e.slotName || e.slot)}`),
    spec: (e) => `Switched to spec ${e.to}`, session: (e) => `New session${e.label ? ': ' + esc(e.label) : ''}`,
    runStart: (e) => `Entered <b>${esc(e.name)}</b>: dungeon run started`, runEnd: (e) => `Dungeon run <b>${esc(e.name)}</b> over (${dur(e.secs)}, ${e.kills} kills, ${e.bosses || 0} bosses)`,
    groupLoot: (e) => `${e.item ? itemIcon(e.item, { size: 'xs' }) + ' ' : ''}${itemName$(e.item, e.link)} → <b>${esc(e.who)}</b>${e.how === 'won' ? ' (won)' : ''}`,
    runLeft: (e) => `Left ${esc(e.name)}`, runBack: (e) => `Back in ${esc(e.name)}`, boss: (e) => `<b>Killed ${esc(e.name)}</b>`, wipe: (e) => `<span class="neg">Wiped on ${esc(e.name)}</span>`,
    grindStart: (e) => `Started grind <b>${esc(e.name)}</b>`, grindPause: (e) => `Paused grind${e.name ? ` <b>${esc(e.name)}</b>` : ''}`, grindResume: (e) => `Resumed grind${e.name ? ` <b>${esc(e.name)}</b>` : ''}`, grindStop: (e) => `Finished grind <b>${esc(e.name)}</b> (${dur(e.secs)}, ${e.kills} kills)`,
    ahPost: (e) => `Posted ${e.link ? itemName$(keyOf(e.link), e.link) : esc(e.name)} ×${e.qty || 1} at ${money(e.unit)}`,
    ahSold: (e) => `Sold ${esc(e.name)}`, ahExpired: (e) => `Expired ${esc(e.name)}`, ahWon: (e) => `Won ${esc(e.name)}`, ahOutbid: (e) => `Outbid on ${esc(e.name)}`, ahRemoved: (e) => `Cancelled ${esc(e.name)}`,
    flightPath: (e) => `New flight path: ${esc(e.name)}`, profession: (e) => `${esc(e.name)} ${e.rank}/${e.max}`,
    cooldownCraft: (e) => `${esc(e.name)}, ready again ${fmtTime(e.readyAt)}`, learn: (e) => `Learned ${esc(e.name || e.spell)}`,
    group: (e) => `Group: ${arr(e.members).map((m) => esc(m.name) + ' ' + (m.level || '')).join(', ') || 'solo'}`,
    disenchant: (e) => `Disenchanted ${e.item ? itemIcon(e.item, { size: 'xs' }) + ' ' + itemName$(e.item, e.link) : ''} → ${e.outItem ? itemIcon(e.outItem, { size: 'xs', count: e.count }) + ' ' + itemName$(e.outItem, e.out) : ''}${e.count > 1 ? ' ×' + e.count : ''}`,
    ahScan: (e) => `Scanned the auction house: ${(e.auctions || 0).toLocaleString()} auctions, ${(e.items || 0).toLocaleString()} items`,
    recipe: (e) => `Learned recipe ${esc(e.name || e.recipe)}`,
    login: () => 'Logged in', logout: () => 'Logged out', skill: (e) => esc(e.text), rep: (e) => esc(e.text), coin: (e) => esc(e.text),
  };
  const EV_LABEL = { xp: 'XP', money: 'Money', coin: 'Coin', loot: 'Loot', kill: 'Kills', ahPost: 'AH posts', receive: 'Received', zone: 'Zones', group: 'Group', flightPath: 'Flight paths', equip: 'Gear', craft: 'Crafts', skill: 'Skills', login: 'Logins', logout: 'Logouts', disenchant: 'Disenchants', profession: 'Professions', death: 'Deaths', grindStart: 'Grind start', grindStop: 'Grind end', grindPause: 'Grind paused', grindResume: 'Grind resumed', runStart: 'Run start', runEnd: 'Run end', runLeft: 'Run left', runBack: 'Run back', boss: 'Bosses', wipe: 'Wipes', groupLoot: 'Group loot', ahScan: 'AH scans', spec: 'Spec', questDone: 'Quests done', questAccept: 'Quests taken', questDrop: 'Quests dropped', level: 'Levels', note: 'Notes', session: 'Sessions', ahSold: 'AH sold', ahExpired: 'AH expired', ahWon: 'AH won', ahOutbid: 'AH outbid', ahRemoved: 'AH cancelled', cooldownCraft: 'Cooldowns', learn: 'Learned', recipe: 'Recipes', rep: 'Reputation' };
  // the loot-money chat line ("You loot 1 Gold ...") is the same money as the 'money' row next to it
  const EV_HIDDEN = { coin: true, place: true };   // place: where things are inside instances, read by placesSeen
  const evRow = (e) => `<div class="ev"><span class="t">${fmtTime(e.t)}</span><span class="what">${EV[e.e] ? EV[e.e](e) : esc(e.e)}</span><span class="where">${esc(e.sub || e.zone || '')}</span></div>`;
  V.journal = function () {
    const all = arr(CH.journal).filter((e) => e && !EV_HIDDEN[e.e]);
    const notes = arr(CH.notes).slice().reverse();
    const kinds = {};
    all.forEach((e) => (kinds[e.e] = (kinds[e.e] || 0) + 1));
    let list = all.slice().reverse();
    if (STATE.jf) list = list.filter((e) => e.e === STATE.jf);
    let h = '';
    if (notes.length) h += `<h2>Your notes</h2><div class="list">${notes.slice(0, 20).map((n) => `<div class="li"><div class="grow"><div>${esc(n.text)}</div><div class="sub">${fmtTime(n.t)} · ${esc(n.sub || n.zone || '')}${n.x != null ? ` (${n.x}, ${n.y})` : ''}</div></div></div>`).join('')}</div>`;
    h += `<h2>Timeline</h2><div class="chips">${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<button data-filter="${k}" class="${STATE.jf === k ? 'on' : ''}">${esc(EV_LABEL[k] || k)} <span>${n}</span></button>`).join('')}</div><div class="tl">${list.slice(0, 500).map(evRow).join('')}</div>`;
    return h;
  };

  // ------------------------------------------------------------ system
  V.system = function () {
    const caps = CH.caps || {};
    let h = `<p class="meta">For Claude: what the addon could read on Forever.</p><div class="diaglist">`;
    Object.entries(CH.diag || {}).sort().forEach(([k, d]) => (h += `<div class="diag${d.err ? ' bad' : ''}"><span class="k">${esc(k)}</span><span class="num">${d.ok || 0} ok${d.err ? ` · <span class="neg">${d.err} errors</span>` : ''}</span>${d.lastErr ? `<div class="sub neg">${esc(d.lastErr)}</div>` : ''}</div>`));
    h += '</div>';
    if (caps.secret) h += `<h3>Values</h3><div class="row wrap">${Object.entries(caps.secret).map(([k, v]) => `<span class="tag ${v === 'readable' ? 'ok' : 'bad'}">${esc(k)}: ${esc(v)}</span>`).join('')}</div>`;
    h += '<h3>Saved data</h3><div class="list fresh">';
    freshness().forEach((f) => {
      h += `<div class="li${f.tab ? ' link' : ''}"${f.tab ? ` data-tab="${f.tab}"` : ''}><span class="dot ${f.st}"></span><div class="grow">${esc(f.label)}${f.st !== 'ok' ? `<div class="sub">${esc(f.how)}</div>` : ''}</div><div class="num"><span class="pill ${f.st}">${f.t ? (f.st === 'old' ? 'out of date · ' : '') + ago(f.t) : FRESH_LABEL.never}</span></div></div>`;
    });
    h += '</div>';
    h += `<p class="dim small">Addon ${esc(DB.addonVersion)} · schema ${DB.schema} · ${Object.keys(ITEMS).length} items · ${Object.keys(SPELLS).length} spells · ${arr(CH.journal).length} events · ${CH.syncs || 0} syncs</p>`;
    return h;
  };

  // ------------------------------------------------------------ install as an app
  // Chrome and Edge offer to install the page as its own app (Dock / Start menu, own window);
  // Safari on a Mac does it with File > Add to Dock (support.apple.com/104996).
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; render(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; render(); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-install]') || !installPrompt) return;
    installPrompt.prompt();
    installPrompt.userChoice.finally(() => { installPrompt = null; render(); });
  });
  function installHint() {
    if (!location.protocol.startsWith('http') || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return '';
    if (installPrompt) return '<button class="install" data-install title="Its own window, in your Dock or Start menu">Install as an app</button>';
    const ua = navigator.userAgent;
    if (/Macintosh/.test(ua) && /Version\/\d+.*Safari\//.test(ua) && !/Chrome|Edg\//.test(ua)) return '<div class="install hint">To keep it in your Dock: <b>File &gt; Add to Dock</b></div>';
    return '';
  }

  // ------------------------------------------------------------ render
  // the character picker (#4): only with more than one character; the one played last comes first
  function charPicker() {
    if (CHARS.length < 2) return '';
    const label = ({ c }) => { const x = ((c.snap || {}).character) || {}; return `${x.name && x.name !== 'World' ? x.name : 'Character'} · ${x.level || '?'} ${x.class || ''}`.trim(); };
    const cur = CHARS.find((x) => x.c === CH || (CH && x.c.snap === CH.snap));
    return `<select class="charpick" data-charpick aria-label="Character">${CHARS.map((x, i) => `<option value="${esc(x.key)}"${x === cur ? ' selected' : ''}>${esc(label(x))}${i === 0 ? ' (played last)' : ''}</option>`).join('')}</select>`
      + (STATE.viewingOther ? `<div class="sub need small">Not the character you played last. Claude's summary is of ${esc(label(CHARS[0]).split(' · ')[0])}; logging in on any character switches back.</div>` : '');
  }
  document.addEventListener('change', (e) => { const el = e.target.closest && e.target.closest('[data-charpick]'); if (el) setChar(el.value); });
  function render() {
    const app = $('#app');
    if (!CH) { app.innerHTML = `<div class="drop"><p><b>Claude Companion</b></p><p>${STATE.loading ? 'Loading your character…' : 'No data yet. Type <b>/reload</b> in game and this page fills in by itself.'}</p></div>`; return; }
    const s = CH.snap || {}, c = s.character || {}, w = c.where || {};
    const xpPct = c.level >= MAX_LEVEL ? 100 : c.xpMax ? (100 * (c.xp || 0)) / c.xpMax : 0;
    const restPct = c.level < MAX_LEVEL && c.xpMax && c.rested ? Math.min(100 - xpPct, (100 * c.rested) / c.xpMax) : 0;
    let body;
    try { body = (V[STATE.tab] || V.overview)(); } catch (e) { body = `<div class="empty">This tab hit an error: ${esc(e.message)}</div>`; console.error(e); }
    const g = CH.grind;
    const fr = freshness();
    const warn = {};
    fr.forEach((f) => { if (f.tab && f.st !== 'ok') warn[f.tab] = true; });
    const tabLabel = (TABS.find((t) => t[0] === STATE.tab) || TABS[0])[1];
    const navBtn = (k) => { const [, l] = TABS.find((t) => t[0] === k), ic = uiIcon(k); return `<button data-tab="${k}" title="${l}" class="${STATE.tab === k ? 'on' : ''}"${STATE.tab === k ? ' aria-current="page"' : ''}><img src="${ICON_URL}${ic}.jpg" alt=""><span>${l}</span>${warn[k] ? '<span class="dot old" title="Some data here is out of date"></span>' : ''}</button>`; };
    app.innerHTML = `<aside class="side">
        <div class="me"><div class="av" title="Level ${c.level || '?'}">${c.level || '?'}</div><div class="nm">${esc(c.name && c.name !== 'World' ? c.name : 'Your character')}</div><div class="dim small">Level ${c.level || '?'} ${esc(c.race || '')} ${esc(c.class || '')}</div>${charPicker()}
          <div class="xp" title="${c.level >= MAX_LEVEL ? 'Max level' : `${(c.xp || 0).toLocaleString()} / ${(c.xpMax || 0).toLocaleString()} XP`}"><i style="width:${xpPct}%"></i><i class="rest" style="width:${restPct}%"></i></div>
          <div class="row sb"><span>${money(c.money, { short: true })}</span><span class="dim small">${esc(w.sub || w.zone || '')}</span></div></div>
        <nav>${NAV_GROUPS.map(([gl, keys]) => `<div class="navg">${gl ? `<div class="navh">${gl}</div>` : ''}${keys.filter((k) => V[k]).map(navBtn).join('')}</div>`).join('')}</nav>
        ${g ? `<div class="live-grind" data-tab="grinds"><span class="tag">${g.paused ? 'paused' : 'grinding'}</span> ${esc(g.name)}</div>` : ''}
        <div class="foot">${installHint()}<button data-tab="system" class="sys${STATE.tab === 'system' ? ' on' : ''}" title="What the addon can read"><img src="${ICON_URL}trade_engineering.jpg" alt="">System</button>
        ${saveStatus(s)}</div>
      </aside>
      <section class="page"><header class="ph"><h1>${esc(tabLabel)}</h1><div class="ph-tools"></div></header><main>${body}</main></section>`;
    // a page's leading tab switcher (and any toolbar marked .lift) sits in the header bar
    const main = app.querySelector('section.page > main'), tools = app.querySelector('.ph-tools');
    while (main.firstElementChild && main.firstElementChild.matches('.seg, .toolbar.lift')) tools.appendChild(main.firstElementChild);
    for (const [id, keyName] of [['bagsearch', 'bagFilter'], ['recsearch', 'recFilter'], ['ahsearch', 'ahFilter']]) {
      const el = $('#' + id);
      if (el) el.addEventListener('input', (e) => { STATE[keyName] = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#' + id); n.focus(); n.setSelectionRange(pos, pos); });
    }
  }

  let RAW = null;   // this computer's own save, as read; DB is what's shown (with other computers' history, js/sync.js)
  // Dual spec is keyed by the game's talent group, 1 and 2 (snap.activeSpec is one of them). The save's
  // reader turns a table with both keys into an array (index 0 and 1), so every page would be one off;
  // the specs are put back under the game's own numbers here, before anything reads them.
  function specsByGroup(db) {
    Object.values((db && db.chars) || {}).forEach((c) => {
      if (c && Array.isArray(c.specs)) c.specs = Object.fromEntries(c.specs.map((sp, i) => [String(i + 1), sp]).filter(([, sp]) => sp));
    });
    return db;
  }
  // which character is shown (#4): the one played last, unless the picker chose another since that
  // character last saved. Logging in on a different character (a newer save) follows it again.
  let CHARS = [];
  // not a cc. key: the pick is this browser's own, never a setting synced to other computers or settings.json
  const PICK_KEY = 'ccLocal.char.pick';
  const BG = new URLSearchParams(location.search).has('background');
  const takenOf = (c) => ((c && c.snap) || {}).taken || 0;
  function pickedChar(keys, chars) {
    let pick = null;
    if (BG) { STATE.viewingOther = false; return keys[0]; }   // the hidden browser writes the snapshot: always the character played last
    try { pick = JSON.parse(localStorage.getItem(PICK_KEY) || 'null'); } catch (e) { pick = null; }
    const newest = keys[0];
    STATE.viewingOther = false;
    if (pick && pick.key !== newest && chars[pick.key] && takenOf(chars[newest]) <= (pick.newest || 0)) { STATE.viewingOther = true; return pick.key; }
    if (pick) try { localStorage.removeItem(PICK_KEY); } catch (e) { /* private mode */ }
    return newest;
  }
  function setChar(key) {
    const newest = CHARS[0];
    try {
      if (!newest || key === newest.key) localStorage.removeItem(PICK_KEY);
      else localStorage.setItem(PICK_KEY, JSON.stringify({ key, newest: takenOf(newest.c) }));
    } catch (e) { /* private mode: the pick lasts until the next load */ }
    if (RAW) load(RAW, { live: STATE.live });
  }
  // AH prices belong to the auction house, not the character (#12): every character on the same realm
  // and faction sees the prices and the newest full scan any of them recorded. Sales, buys and posts
  // stay the character's own. The saved data is not changed; this is the view the tabs read.
  // the house: realm (Forever reads none) or else the server id from the character's GUID, and the faction; a
  // character saved before the server id was recorded shares with no one until its next save
  const ahHouse = (c) => { const ch = ((c && c.snap) || {}).character || {}; const realm = ch.realm || (ch.server ? 'server:' + ch.server : '');
    return realm && ch.faction ? realm + '|' + ch.faction : null; };
  function withSharedAh(chars, key) {
    const me = chars[key], house = ahHouse(me);
    if (!house) return me;
    const others = Object.keys(chars).filter((k) => k !== key && chars[k] && chars[k].snap && chars[k].ah && ahHouse(chars[k]) === house);
    if (!others.length) return me;
    const own = me.ah || {}, prices = {};
    let lastScan = own.lastScan || null;
    [key, ...others].forEach((k) => {
      const ah = chars[k].ah || {};
      Object.entries(ah.prices || {}).forEach(([ik, p]) => {
        if (!p) return;
        const q = prices[ik];
        if (!q) { prices[ik] = Object.assign({}, p, { obs: arr(p.obs).slice() }); return; }
        const seen = new Set(q.obs.map((o) => o && o.t + '|' + (o.src || '')));
        arr(p.obs).forEach((o) => { if (o && !seen.has(o.t + '|' + (o.src || ''))) q.obs.push(o); });
        q.obs.sort((a, b) => (a.t || 0) - (b.t || 0));
        if ((p.last || 0) > (q.last || 0)) Object.assign(q, p, { obs: q.obs });
      });
      if (ah.lastScan && (!lastScan || (ah.lastScan.t || 0) > (lastScan.t || 0))) lastScan = ah.lastScan;
    });
    return Object.assign({}, me, { ah: Object.assign({}, own, { prices, lastScan }) });
  }
  function load(db, opts) {
    RAW = specsByGroup(db || {});
    DB = RAW;
    try { if (window.CC && window.CC.syncView) DB = specsByGroup(window.CC.syncView(RAW) || RAW); } catch (e) { console.warn('sync view', e); DB = RAW; }
    DE_SEEN = null; PLACES = null;
    const chars = DB.chars || {};
    const keys = Object.keys(chars).filter((k) => chars[k] && chars[k].snap);
    if (!keys.length) { CH = null; CHARS = []; render(); return; }
    keys.sort((a, b) => ((chars[b].snap || {}).taken || 0) - ((chars[a].snap || {}).taken || 0));
    CHARS = keys.map((k) => ({ key: k, c: chars[k] }));
    CH = withSharedAh(chars, pickedChar(keys, chars));
    ITEMS = DB.items || {};
    SPELLS = DB.spells || {};
    ITEM_BY_ID = {};
    for (const [k, it] of Object.entries(ITEMS)) if (it.id && (!ITEM_BY_ID[it.id] || (it.tip && !ITEM_BY_ID[it.id].tip))) ITEM_BY_ID[it.id] = Object.assign({ key: k }, it);
    STATE.live = !!(opts && opts.live);
    render();
    document.dispatchEvent(new CustomEvent('cc:loaded', { detail: { live: STATE.live } }));
  }
  // the combat log is read after the save: the Grinds tab draws its deaths once it is in
  document.addEventListener('cc:combatstate', () => { if (CH && STATE.tab === 'grinds') render(); });
  const loadText = (binary, opts) => load(window.CCLua.parse(binary).ClaudeCompanionDB, opts);
  // for view modules in their own files (js/gear.js): they add V.<tab> and use these helpers
  window.CC = {
    load, loadText, V, reload: () => RAW && load(RAW, { live: STATE.live }),
    setChar, get CHARS() { return CHARS; },
    api: { get CH() { return CH; }, get SPELLS() { return SPELLS; }, get RAW() { return RAW; }, get DB() { return DB; }, STATE, GD, esc, arr, money, icon, itemIcon, anyItemIcon, anyItemName, gdItem, gdTip,
      gdSourceLines, itemGates, buyLine, questLine, questRoute, coinText, recipeLine, planPrice, priceOf, trackerStats, goldOf, lootStrip, ago, dur, fmtTime, flipsOf, sellThrough, buyListOf, positionsOf, paperOf, weeklyOf, cooldowns, craftCost, craftProfit, vendorPrice, specTrees, specLabel, TREE_NAMES, gearIds, item, byId, render, QCOL, deOutcome, placesSeen,
      itemLink, itemIconOf, itemCell, itemInline, uiIcon, UI_ICON, PROF_ICON, ownedCount, knownRecipe, recipeNeeds },
  };

  // ------------------------------------------------------------ data sources
  // 1) data embedded in a published copy, 2) the local server (app mode), 3) drag and drop the saved file.
  const hashTab = (location.hash || '').slice(1);
  // any tab name: tabs from js/gear.js and js/cards.js register after this runs (an unknown one shows the Overview)
  if (/^[a-z]+$/.test(hashTab)) STATE.tab = hashTab;
  const embedded = document.getElementById('cc-embedded');
  const binary = (buf) => { const bytes = new Uint8Array(buf); let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return out; };
  if (embedded && embedded.textContent.trim().length > 2) {
    load(JSON.parse(embedded.textContent));
  } else if (location.protocol.startsWith('http')) {
    // app mode: the local Claude Companion server reads the game's saved
    // file directly; we ask every 3 seconds whether it changed
    let lastStamp = null, busy = false;
    STATE.loading = true;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const st = await (await fetch('api/stamp', { cache: 'no-store' })).json();
        if (st.host || st.os) STATE.device = { host: st.host || null, os: st.os || null };   // which computer (snapshot.device)
        if (STATE.game !== st.game) { STATE.game = st.game; if (CH) render(); }   // is the game running on this computer (true / false / null = can't tell)
        if (st.stamp && st.stamp !== lastStamp) {
          const buf = await (await fetch('api/data', { cache: 'no-store' })).arrayBuffer();
          lastStamp = st.stamp;
          STATE.saveStamp = st.stamp;   // the save file's modified time this data came from (snapshot.saveModified)
          STATE.loading = false;
          loadText(binary(buf), { live: true });
        } else if (!st.stamp) { STATE.loading = false; if (!CH) render(); }
        if (STATE.live === false && CH) { STATE.live = true; render(); }
      } catch (e) {
        if (CH && STATE.live) { STATE.live = false; render(); }
      }
      busy = false;
    };
    poll();
    setInterval(poll, 3000);
    setInterval(() => { if (CH && !document.querySelector('input:focus')) render(); }, 60000);
  }
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => loadText(binary(r.result));
    r.readAsArrayBuffer(f);
  });
  render();
})();
