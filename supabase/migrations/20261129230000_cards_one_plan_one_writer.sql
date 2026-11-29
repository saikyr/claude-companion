-- The From Claude cards, written by one thread per plan, from the list as it is now, and caught up after every
-- save (#187). On 29 Nov several coaching threads rewrote cc.claude.cards seven times in 25 minutes, each
-- reading the stored list, changing it and writing the whole list back: the last write won, a thread that had
-- read an older list put withdrawn cards back, and two threads split and merged the same fight card. Nothing
-- told Claude a save was waiting either: the hourly refresh COACHING.md described had never been set up.
--
-- 1. A write names the list it was made from. `private.claude_cards(<account>)` gives the stored list with its
--    `version` (the record's seq); `private.claude_put_setting` takes the cards.json text with three more
--    top-level fields: "base" (that version; null when nothing is stored yet), "writer" (who writes: the
--    coaching thread's title, or "Hourly card refresh") and, optionally, "seen" (the `seq` of the newest save in
--    claude_cards' `saves` that the write accounts for). A write from an older list is refused: read again, change
--    that, write again. A write that changes no card stores nothing new (the version stays), so the hourly refresh
--    doesn't push a thread mid-edit into a re-read.
-- 2. One writer per plan. The writer that last changed a card of a `group` keeps that plan for 2 hours from
--    its last write (private.card_owners). Another writer's change to it is refused, naming who keeps it and
--    until when, unless it says "take": ["<group>"] (only when he asked that thread to change the plan). A
--    background run ("background": true, the hourly refresh) never takes a plan and leaves a kept one alone.
-- 3. One open card per place: two open cards with the same `order` in the same plan (or both without a plan)
--    are refused (rule `slot`, also in tools/check-cards.py). Closed cards keep their order.
-- 4. What Claude has caught up with: the setting cc.claude.seen ({"seq", "t" of the newest claude_wake handled, "at", "by"}),
--    by the record's seq, not the save's time: a save another computer sends late (played offline, a clock behind)
--    still comes after it,
--    written by the database only (like cc.claude.cards) through a write's "seen" or `private.claude_seen`, so
--    every computer can show when Claude hasn't seen a save (js/cards.js).
-- The earlier functions are renamed, not changed: private.claude_store_cards is the gate and write of
-- 20261124090000_card_gate_flag_old.sql, private.check_cards_card the card checks of
-- 20261126050000_card_gate_order_checks.sql. public.cc_put_cards (a friend's computer, merged card by card,
-- 20261124120000_cards_from_a_computer.sql) is the same apart from calling the store directly.

alter function private.claude_put_setting(uuid, text, text) rename to claude_store_cards;
alter function private.check_cards(uuid, jsonb) rename to check_cards_card;

create table if not exists private.card_owners (
  account uuid not null,
  grp text not null,
  writer text not null,
  t timestamptz not null default now(),
  primary key (account, grp)
);
revoke all on private.card_owners from public, anon, authenticated;

-- the card checks, then one open card per place
create or replace function private.check_cards(p_account uuid, p_cards jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare out jsonb := private.check_cards_card(p_account, p_cards);
begin
  if jsonb_typeof(p_cards) = 'object' and jsonb_typeof(p_cards->'cards') = 'array' then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('card', id, 'rule', 'slot', 'msg',
               'order ' || ord || case when grp = '' then ' (no plan)' else ' of plan "' || grp || '"' end || ' is taken by card ' || first_id
               || ': one open card per place (mark one done or withdrawn, or give it another order)') order by o)
        from (select x->>'id' id, o, (x->>'order')::int ord,
                     coalesce(case when jsonb_typeof(x->'group') = 'string' then x->>'group' end, '') grp,
                     first_value(x->>'id') over w first_id, row_number() over w k
                from jsonb_array_elements(p_cards->'cards') with ordinality e(x, o)
               where jsonb_typeof(x) = 'object' and jsonb_typeof(x->'order') = 'number' and (x->'order')::text ~ '^[0-9]{1,4}$'
                 and jsonb_typeof(coalesce(x->'status', '"open"')) = 'string' and coalesce(x->>'status', 'open') = 'open'
              window w as (partition by coalesce(case when jsonb_typeof(x->'group') = 'string' then x->>'group' end, ''), (x->>'order')::int order by o)) q
       where k > 1), '[]'::jsonb);
  end if;
  return out;
end $$;

-- the setting cc.claude.seen: the newest save (claude_wake record, by its seq) Claude has caught up with; it only
-- moves forward, and never past the newest save there is
create or replace function private.claude_seen(p_account uuid, p_seq bigint, p_writer text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare root uuid; now_t bigint := extract(epoch from now())::bigint; cur jsonb; v text; n int; newest bigint; wt bigint;
begin
  select coalesce(merged_into, id) into root from public.accounts where id = p_account;
  if root is null then raise exception 'no such account'; end if;
  if p_writer is null or btrim(p_writer) = '' or length(p_writer) > 80 then raise exception 'say who caught up (at most 80 characters)'; end if;
  select max(r.seq) into newest from public.records r join public.accounts a on a.id = r.account_id
   where coalesce(a.merged_into, a.id) = root and not a.retired and r.kind = 'claude_wake';
  if p_seq is null or p_seq < 0 or newest is null or p_seq > newest then
    raise exception 'seen is the seq of the newest save you handled, from private.claude_cards saves (the newest save there is %)', coalesce(newest::text, 'none');
  end if;
  select max(r.t) into wt from public.records r join public.accounts a on a.id = r.account_id
   where coalesce(a.merged_into, a.id) = root and not a.retired and r.kind = 'claude_wake' and r.seq <= p_seq;
  perform private.lock_account(root);
  select case when r.data->>'v' ~ '^\s*\{' then (r.data->>'v')::jsonb end into cur from public.records r where r.account_id = root and r.id = 'setting|cc.claude.seen';
  if cur is not null and jsonb_typeof(cur->'seq') = 'number' and (cur->>'seq')::numeric >= p_seq then
    return cur || jsonb_build_object('moved', false);
  end if;
  v := jsonb_build_object('seq', p_seq, 't', wt, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', btrim(p_writer))::text;
  update public.records set data = jsonb_build_object('k', 'cc.claude.seen', 'v', v, 't', now_t), t = now_t, device_id = null,
         seq = nextval('public.records_seq'), updated_at = now()
   where account_id = root and id = 'setting|cc.claude.seen';
  get diagnostics n = row_count;
  if n = 0 then
    insert into public.records (account_id, id, device_id, char_key, kind, t, data, mutable)
      values (root, 'setting|cc.claude.seen', null, '*', 'setting', now_t, jsonb_build_object('k', 'cc.claude.seen', 'v', v, 't', now_t), true);
    update public.accounts set records = records + 1 where id = root;
  end if;
  return v::jsonb || jsonb_build_object('moved', true);
end $$;

-- a stored list with the time of each stale mark left out (the gate stamps a mark each time it makes it), to tell
-- whether a write changed anything
create or replace function private.cards_unmarked_time(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p->'cards') <> 'array' then p else jsonb_set(p, '{cards}', (
    select coalesce(jsonb_agg(case when jsonb_typeof(x) = 'object' and jsonb_typeof(x->'stale') = 'array'
             then jsonb_set(x, '{stale}', (select coalesce(jsonb_agg(case when jsonb_typeof(m) = 'object' then m - 't' else m end order by k), '[]'::jsonb)
                                             from jsonb_array_elements(x->'stale') with ordinality q(m, k)))
             else x end order by ord), '[]'::jsonb)
      from jsonb_array_elements(p->'cards') with ordinality e(x, ord))) end
$$;

-- the write: from the list as it is now, by the plan's writer, then the gate and the write as before
create or replace function private.claude_put_setting(p_account uuid, p_key text, p_value text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare root uuid; incoming jsonb; rec public.records; base bigint; wr text; bg boolean; takes text[] := '{}'; seen_t bigint;
  prev jsonb := '[]'::jsonb; touched text[]; problems text[] := '{}'; o private.card_owners; res jsonb; g text; ver bigint; taken text[] := '{}';
begin
  if p_key not in ('cc.claude.cards') then raise exception 'Claude writes only cc.claude.cards'; end if;
  if p_value is null or octet_length(p_value) > 60000 then raise exception 'the value must be text of at most 60 KB'; end if;
  incoming := p_value::jsonb;   -- must be JSON (cards.json's format)
  select coalesce(merged_into, id) into root from public.accounts where id = p_account;
  if root is null then raise exception 'no such account'; end if;
  if jsonb_typeof(incoming) is distinct from 'object' then
    raise exception 'cards refused: the top level is {"schema": 1, "base": <version>, "writer": "<who>", "cards": [...]}';
  end if;
  if jsonb_typeof(incoming->'writer') is distinct from 'string' or btrim(incoming->>'writer') = '' or length(incoming->>'writer') > 80 then
    raise exception 'cards refused: say who writes them, "writer": "<your thread''s title>" (or "Hourly card refresh"), at most 80 characters, at the top level';
  end if;
  wr := btrim(incoming->>'writer');
  incoming := jsonb_set(incoming, '{writer}', to_jsonb(wr));
  if not (incoming ? 'base') or jsonb_typeof(incoming->'base') not in ('number', 'null')
     or (jsonb_typeof(incoming->'base') = 'number' and (incoming->>'base') !~ '^[0-9]{1,18}$') then
    raise exception 'cards refused: say which list you changed, "base": <version from select private.claude_cards(''<account>'')> (null when no list is stored)';
  end if;
  base := case when jsonb_typeof(incoming->'base') = 'number' then (incoming->>'base')::bigint end;
  if incoming ? 'background' and jsonb_typeof(incoming->'background') is distinct from 'boolean' then raise exception 'cards refused: background is true or false'; end if;
  bg := coalesce((incoming->>'background')::boolean, false);
  if incoming ? 'take' then
    if jsonb_typeof(incoming->'take') <> 'array' or exists (select 1 from jsonb_array_elements(incoming->'take') x where jsonb_typeof(x) <> 'string') then
      raise exception 'cards refused: take is a list of plan names (each card''s group)';
    end if;
    select coalesce(array_agg(x), '{}') into takes from jsonb_array_elements_text(incoming->'take') x;
    if bg and cardinality(takes) > 0 then raise exception 'cards refused: a background run never takes a plan'; end if;
  end if;
  if incoming ? 'seen' and (jsonb_typeof(incoming->'seen') <> 'number' or (incoming->>'seen') !~ '^[0-9]{1,18}$') then
    raise exception 'cards refused: seen is the seq of the newest save (private.claude_cards saves) your write accounts for';
  end if;
  seen_t := case when incoming ? 'seen' then (incoming->>'seen')::bigint end;

  perform private.lock_account(root);
  select r.* into rec from public.records r where r.account_id = root and r.id = 'setting|' || p_key;
  if rec.id is not null and base is distinct from rec.seq then
    raise exception 'cards refused: the cards changed since you read them (version % now, written % UTC by %; yours is %). Read select private.claude_cards(''%'') again, make your change on that list and write again: nothing was written.',
      rec.seq, to_char(to_timestamp(rec.t) at time zone 'utc', 'YYYY-MM-DD HH24:MI'), coalesce(rec.data->>'writer', 'an older write'), coalesce(base::text, 'none'), root;
  end if;
  if rec.id is null and base is not null then
    raise exception 'cards refused: no cards are stored yet, so base is null (yours is %)', base;
  end if;
  if rec.id is not null and jsonb_typeof((rec.data->>'v')::jsonb->'cards') = 'array' then prev := (rec.data->>'v')::jsonb->'cards'; end if;

  -- the plans this write changes: a card added, taken out or changed in any way (its stale marks aside)
  if jsonb_typeof(incoming->'cards') = 'array' then
    with p as (select x->>'id' id, x - 'stale' x from jsonb_array_elements(prev) x where jsonb_typeof(x) = 'object'),
         n as (select x->>'id' id, x - 'stale' x from jsonb_array_elements(incoming->'cards') x where jsonb_typeof(x) = 'object')
    select coalesce(array_agg(distinct q.g) filter (where q.g is not null), '{}') into touched from (
      select unnest(array[case when jsonb_typeof(n.x->'group') = 'string' then n.x->>'group' end,
                          case when jsonb_typeof(p.x->'group') = 'string' then p.x->>'group' end]) g
        from p full join n on p.id = n.id where p.x is distinct from n.x) q;
    for o in select * from private.card_owners c where c.account = root and c.grp = any(touched) and c.writer <> wr and c.t > now() - interval '2 hours' order by c.grp loop
      if bg then
        problems := problems || format('plan "%s" is being worked on by "%s" (last write %s UTC): a background run leaves it alone until %s UTC',
          o.grp, o.writer, to_char(o.t at time zone 'utc', 'HH24:MI'), to_char((o.t + interval '2 hours') at time zone 'utc', 'HH24:MI'));
      elsif not o.grp = any(takes) then
        problems := problems || format('plan "%s" is kept by "%s" (last write %s UTC, free from %s UTC): send your change to that thread; only if he asked you, in your thread, to change this plan, add "take": ["%s"] and tell him you took it over',
          o.grp, o.writer, to_char(o.t at time zone 'utc', 'YYYY-MM-DD HH24:MI'), to_char((o.t + interval '2 hours') at time zone 'utc', 'HH24:MI'), o.grp);
      else
        taken := taken || o.grp;
      end if;
    end loop;
    if cardinality(problems) > 0 then
      raise exception 'cards refused (% problems; nothing was written): %', cardinality(problems), array_to_string(problems, ' | ');
    end if;
  end if;

  -- the gate and the write (the writer stays in the stored list, so the app knows its cards come from the coach)
  res := private.claude_store_cards(root, p_key, (incoming - 'base' - 'background' - 'take' - 'seen')::text);
  update public.records set data = data || jsonb_build_object('writer', wr)
   where account_id = root and id = 'setting|' || p_key
   returning seq into ver;
  -- nothing changed (the hourly refresh with nothing to do, writing back the list it read to mark the saves it
  -- handled, and the gate gave every fact the same marks): the record stays as it was, at the same version, so
  -- no other thread's next write is refused for a list that didn't change
  if rec.id is not null and rec.data->>'v' ~ '^\s*\{' and exists (select 1 from public.records r where r.account_id = root and r.id = 'setting|' || p_key
       and r.data - 't' - 'v' - 'writer' = rec.data - 't' - 'v' - 'writer'
       and private.cards_unmarked_time((r.data->>'v')::jsonb - 'writer') = private.cards_unmarked_time((rec.data->>'v')::jsonb - 'writer')) then
    update public.records set data = rec.data, t = rec.t, seq = rec.seq, device_id = rec.device_id, updated_at = rec.updated_at
     where account_id = root and id = 'setting|' || p_key;
    ver := rec.seq;
    res := res || jsonb_build_object('unchanged', true);
  end if;
  if not bg then
    foreach g in array coalesce(touched, '{}') loop
      insert into private.card_owners (account, grp, writer, t) values (root, g, wr, now())
        on conflict (account, grp) do update set writer = excluded.writer, t = excluded.t;
    end loop;
  end if;
  if seen_t is not null then perform private.claude_seen(root, seen_t, wr); end if;
  return res || jsonb_build_object('version', ver, 'writer', wr, 'plans', to_jsonb(coalesce(touched, '{}')), 'taken', to_jsonb(taken),
    'seen', (select case when r.data->>'v' ~ '^\s*\{' then (r.data->>'v')::jsonb end from public.records r where r.account_id = root and r.id = 'setting|cc.claude.seen'));
end $$;

-- everything a card write needs, in one read: the stored list and its version, who keeps which plan, what he
-- did with the cards, and the saves Claude hasn't caught up with yet
create or replace function private.claude_cards(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare root uuid; rec public.records; seen jsonb; st jsonb; since bigint;
begin
  select coalesce(merged_into, id) into root from public.accounts where id = p_account;
  if root is null then raise exception 'no such account'; end if;
  select r.* into rec from public.records r where r.account_id = root and r.id = 'setting|cc.claude.cards';
  select case when r.data->>'v' ~ '^\s*\{' then (r.data->>'v')::jsonb end into seen from public.records r where r.account_id = root and r.id = 'setting|cc.claude.seen';
  select case when r.data->>'v' ~ '^\s*\{' then (r.data->>'v')::jsonb end into st
    from public.records r join public.accounts a on a.id = r.account_id
   where coalesce(a.merged_into, a.id) = root and not a.retired and r.id = 'setting|cc.claude.cardsState' order by r.t desc limit 1;
  since := coalesce((seen->>'seq')::bigint, 0);
  return jsonb_build_object(
    'version', rec.seq,
    'written', case when rec.id is not null then to_char(to_timestamp(rec.t) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
    'writer', rec.data->>'writer',
    'cards', coalesce(case when rec.id is not null and jsonb_typeof((rec.data->>'v')::jsonb->'cards') = 'array' then (rec.data->>'v')::jsonb->'cards' end, '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('group', c.grp, 'writer', c.writer,
                'last', to_char(c.t at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'keptUntil', to_char((c.t + interval '2 hours') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'kept', c.t > now() - interval '2 hours') order by c.grp)
              from private.card_owners c where c.account = root), '[]'::jsonb),
    'seen', seen,
    'state', st,
    -- the saves after the last one Claude handled, in the order they reached the database (seq), oldest first
    'saves', coalesce((select jsonb_agg(jsonb_build_object('seq', w.seq, 't', w.t, 'at', to_char(to_timestamp(w.t) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'data', w.data) order by w.seq)
               from (select r.seq, r.t, r.data from public.records r join public.accounts a on a.id = r.account_id
                      where coalesce(a.merged_into, a.id) = root and not a.retired and r.kind = 'claude_wake' and r.seq > since
                      order by r.seq limit 100) w), '[]'::jsonb),
    'savesMore', greatest(0, (select count(*) from public.records r join public.accounts a on a.id = r.account_id
                               where coalesce(a.merged_into, a.id) = root and not a.retired and r.kind = 'claude_wake' and r.seq > since) - 100));
end $$;

-- cc.claude.seen has one writer too: the database (no device)
create trigger claude_seen_one_writer before insert or update on public.records
  for each row when (new.id = 'setting|cc.claude.seen') execute function private.claude_cards_one_writer();

-- a friend's computer's cards.json: as in 20261124120000_cards_from_a_computer.sql, into the store directly (it
-- merges card by card under the account's lock, so it needs no base, and a friend's Claude keeps no plans)
create or replace function public.cc_put_cards(p_key text, p_value text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.devices; incoming jsonb; prev jsonb; origin jsonb; merged jsonb; res jsonb; n int;
begin
  d := private.device_of(p_key);
  if d.id is null then raise exception 'unknown device'; end if;
  if p_value is null or octet_length(p_value) > 60000 then
    return jsonb_build_object('ok', false, 'error', 'cards.json must be at most 60 KB', 'refused', true);
  end if;
  begin incoming := p_value::jsonb;
  exception when others then return jsonb_build_object('ok', false, 'error', 'cards.json is not JSON', 'refused', true);
  end;
  if jsonb_typeof(incoming) <> 'object' or jsonb_typeof(incoming->'cards') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'cards.json must be {"schema": 1, "cards": [...]}', 'refused', true);
  end if;
  perform private.lock_account(d.account_id);
  -- the account may have joined another one while this call waited: write into where it is now (as cc_push)
  d := private.device_of(p_key);
  if d.id is null then raise exception 'unknown device'; end if;
  perform private.lock_account(d.account_id);
  select case when jsonb_typeof((r.data->>'v')::jsonb->'cards') = 'array' then (r.data->>'v')::jsonb->'cards' end,
         case when jsonb_typeof(r.data->'from') = 'object' then r.data->'from' end
    into prev, origin
    from public.records r where r.account_id = d.account_id and r.id = 'setting|cc.claude.cards';
  prev := coalesce(prev, '[]'::jsonb); origin := coalesce(origin, '{}'::jsonb);
  with s as (select x, o from jsonb_array_elements(prev) with ordinality e(x, o)),
       f as (select distinct on (x->>'id') x, o from jsonb_array_elements(incoming->'cards') with ordinality e(x, o)
              where jsonb_typeof(x) = 'object' and jsonb_typeof(x->'id') = 'string' order by x->>'id', o),
       bad as (select x, o from jsonb_array_elements(incoming->'cards') with ordinality e(x, o)
                where jsonb_typeof(x) <> 'object' or jsonb_typeof(x->'id') is distinct from 'string'),
       picked as (
         select case when f.x is not null and coalesce(private.card_time(f.x), 0) >= coalesce(private.card_time(s.x), 0) then f.x else s.x end x,
                (f.x is not null and coalesce(private.card_time(f.x), 0) >= coalesce(private.card_time(s.x), 0)) mine, 0 g, s.o
           from s left join f on jsonb_typeof(s.x) = 'object' and f.x->>'id' = s.x->>'id'
          where f.x is not null or jsonb_typeof(s.x) <> 'object' or origin->>(s.x->>'id') is distinct from d.id::text
         union all
         select f.x, true, 1, f.o from f where not exists (select 1 from s where jsonb_typeof(s.x) = 'object' and s.x->>'id' = f.x->>'id')
         union all
         select x, false, 2, o from bad)
  select coalesce(jsonb_agg(x order by g, o), '[]'::jsonb),
         coalesce(jsonb_object_agg(x->>'id', case when mine then to_jsonb(d.id::text) else origin->(x->>'id') end)
                    filter (where jsonb_typeof(x) = 'object' and x->>'id' is not null and (mine or origin ? (x->>'id'))), '{}'::jsonb)
    into merged, origin from picked;
  n := jsonb_array_length(merged);
  begin
    res := private.claude_store_cards(d.account_id, 'cc.claude.cards', jsonb_set(incoming, '{cards}', merged)::text);
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm, 'refused', true);
  end;
  update public.records set data = data || jsonb_build_object('from', origin)
   where account_id = d.account_id and id = 'setting|cc.claude.cards';
  return res || jsonb_build_object('ok', true, 'cards', n);
end $$;

revoke all on function private.check_cards(uuid, jsonb), private.check_cards_card(uuid, jsonb), private.claude_put_setting(uuid, text, text),
  private.claude_store_cards(uuid, text, text), private.claude_seen(uuid, bigint, text), private.claude_cards(uuid),
  private.cards_unmarked_time(jsonb)
  from public, anon, authenticated;
revoke all on function public.cc_put_cards(text, text) from public;
grant execute on function public.cc_put_cards(text, text) to anon, authenticated;
