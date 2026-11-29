-- The card gate's rate pattern (private.answer_pat('pct'), last in 20261124090000_card_gate_flag_old.sql, never
-- edited) no longer reads a share of health or mana as a drop rate (#186): "he switches weapons at 40 percent
-- health", "below 20% of his max health" are boss phases, not rates. Same pattern as tools/answer_rules.py PCT.
-- Every other pattern is unchanged.

create or replace function private.answer_pat(p text) returns text language sql immutable set search_path = '' as $$
  select case p
    when 'script' then '(^|[^a-z0-9])/(run|script|console|dump)\y'
    when 'layer' then '\ylayer(s|ing|ed)?\y|\ylayer-?hop'
    when 'wowhead' then 'wowhead'
    when 'profit' then '\yprofit'
    when 'flips' then '\yflip'
    when 'pct' then '\d(\.\d+)?\s*(%|percent\y)(?!\s*(of\s+)?((his|her|its|their|the|your|boss|boss''s|max|maximum)\s+){0,3}(health|hp|mana|life)\y)|\y(\d+|one|two|three|a) in (\d|ten|five|four|three|two)'
    when 'sample' then '\d[\d,]*\s*(corpses|kills|looted)|\yn\s*=\s*\d|\yclassic\y|\yunknown\y'
    when 'gph_num' then '\d[\d,.]*\s*k?\s*(g|gold)\s*(/|per|an|a|each|every)\s*(h|hr|hour)\y|\d[\d,.]*\s*k?\s*(g|gold)\s*hourly\y|\d[\d,.]*\s*k\s*/\s*(h|hr|hour)\y'
    when 'gph_ok' then '\ymeasured\y|grinds tab|dungeons tab|\yunknown\y|\yapp''?s? (gph|says|shows|measured|tracked)'
    when 'duo' then '\y(duo|duos|duoed|duoing|duoable|duo-able|solo|solos|soloed|soloing|soloable|solo-able|two-man|2-man|two man|2 man)\y'
    when 'duo_ok' then '\yunknown\y|not measured|measured run|your (own )?measured'
    when 'card_duo_ok' then '\yunknown\y|not measured'
    when 'src' then '^(game\.drop:\d{1,9}:\d{1,12}|(grind|run):[^@#]+@\d{4}-\d\d-\d\dT[\d:.]+Z#(gph|gph_low|gph_high|kills|hours|deaths)|flips#(profit|sold|paid)|snapshot#[A-Za-z0-9_]+(\[[A-Za-z0-9_]+=[^]]+\])?(\.[A-Za-z0-9_]+(\[[A-Za-z0-9_]+=[^]]+\])?)*|ah:[1-9]\d{0,8}@\d{9,11}#(min|med))$'
  end $$;
