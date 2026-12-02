-- The Unicode table and adapted algorithm are licensed in supabase/schemas/folders.sql.

CREATE OR REPLACE FUNCTION private.folder_name_within_limit (
  value      text,
  max_length integer
)
  RETURNS boolean
  LANGUAGE plpgsql
  IMMUTABLE
  PARALLEL SAFE
  STRICT
  SET search_path TO ''
  AS $function$
declare
  -- Each transition packs the start of a code point range and a 4-bit category.
  -- BEGIN GENERATED GRAPHEME DATA
  -- unicode-segmenter 0.17.3. Regenerate with node scripts/generate-folder-grapheme-data.mjs.
  category_transitions constant integer[] := array[
    2, 166, 178, 209, 226, 512, 2034, 2560, 2708, 2720, 2770, 2788,
    2800, 12291, 14080, 18483, 18592, 22803, 23520, 23539, 23552, 23571, 23600, 23619,
    23648, 23667, 23680, 24585, 24672, 24835, 25008, 25026, 25040, 25779, 26112, 26371,
    26384, 28003, 28121, 28128, 28147, 28240, 28275, 28304, 28323, 28384, 28921, 28928,
    28947, 28960, 29443, 29872, 31331, 31504, 32435, 32576, 32723, 32736, 33123, 33184,
    33203, 33344, 33363, 33408, 33427, 33504, 34195, 34240, 35081, 35104, 35187, 35328,
    36003, 36393, 36403, 36923, 36928, 37215, 37795, 37819, 37827, 37840, 37867, 37907,
    38043, 38099, 38123, 38144, 38163, 38287, 38400, 38435, 38464, 38799, 38912, 38931,
    38955, 38976, 39263, 39568, 39599, 39696, 39727, 39728, 39791, 39840, 39875, 39888,
    39907, 39931, 39955, 40016, 40059, 40080, 40123, 40147, 40160, 40307, 40320, 40399,
    40416, 40447, 40448, 40483, 40512, 40719, 40736, 40931, 40944, 40979, 41019, 41024,
    41923, 41936, 41963, 42003, 42032, 42099, 42128, 42163, 42208, 42259, 42272, 42755,
    42784, 42835, 42848, 43027, 43067, 43072, 43359, 43664, 43695, 43792, 43823, 43840,
    43871, 43936, 43971, 43984, 44011, 44051, 44128, 44147, 44187, 44192, 44219, 44243,
    44256, 44579, 44608, 44959, 44963, 45056, 45075, 45099, 45120, 45407, 45712, 45743,
    45840, 45871, 45888, 45919, 45984, 46019, 46032, 46051, 46091, 46099, 46160, 46203,
    46224, 46267, 46291, 46304, 46419, 46464, 46543, 46560, 46591, 46592, 46627, 46656,
    46879, 46880, 47139, 47152, 48099, 48123, 48131, 48155, 48176, 48235, 48272, 48299,
    48339, 48352, 48499, 48512, 49155, 49179, 49219, 49232, 49503, 49808, 49839, 50080,
    50115, 50128, 50147, 50203, 50256, 50275, 50320, 50339, 50400, 50515, 50544, 50575,
    50608, 50723, 50752, 51219, 51243, 51264, 52163, 52176, 52203, 52211, 52251, 52259,
    52283, 52304, 52323, 52368, 52387, 52448, 52563, 52592, 52771, 52800, 53051, 53056,
    53251, 53291, 53312, 53599, 54195, 54224, 54243, 54267, 54291, 54352, 54379, 54416,
    54443, 54483, 54505, 54512, 54643, 54656, 54819, 54848, 55315, 55339, 55360, 56483,
    56496, 56563, 56587, 56611, 56656, 56675, 56688, 56715, 56819, 56832, 57131, 57152,
    58131, 58144, 58171, 58179, 58288, 58483, 58608, 60179, 60192, 60219, 60227, 60368,
    60547, 60656, 61827, 61856, 62291, 62304, 62323, 62336, 62355, 62368, 62443, 62464,
    63251, 63483, 63491, 63568, 63587, 63616, 63699, 63872, 63891, 64464, 64611, 64624,
    65551, 66224, 66259, 66331, 66339, 66432, 66451, 66491, 66515, 66559, 66560, 66831,
    66923, 66947, 66991, 67043, 67103, 67104, 67167, 67184, 67311, 67347, 67423, 67619,
    67632, 67659, 67667, 67696, 67795, 67823, 67824, 68051, 68064, 69637, 71181, 72332,
    73728, 79315, 79360, 94499, 94560, 95011, 95056, 95523, 95552, 96035, 96064, 96271,
    97091, 97131, 97139, 97259, 97379, 97403, 97427, 97600, 97747, 97760, 98483, 98530,
    98547, 98560, 100435, 100464, 101011, 101024, 102915, 102971, 103027, 103067, 103104, 103179,
    103203, 103227, 103315, 103360, 106867, 106907, 106931, 106944, 107023, 107867, 107875, 107899,
    107907, 108016, 108035, 108048, 108067, 108080, 108115, 108251, 108339, 108496, 108531, 108544,
    109315, 110048, 110083, 110272, 110595, 110667, 110672, 110783, 110800, 110911, 111427, 111595,
    111651, 111711, 111824, 112307, 112448, 112643, 112683, 112703, 113179, 113187, 113259, 113283,
    113391, 113408, 113599, 113632, 114275, 114299, 114307, 114347, 114387, 114411, 114419, 114496,
    115275, 115395, 115531, 115555, 115584, 118019, 118064, 118083, 118299, 118307, 118416, 118483,
    118496, 118595, 118608, 118651, 118659, 118688, 121859, 122880, 131250, 131267, 131294, 131298,
    131328, 131714, 131824, 132036, 132048, 132244, 132256, 132610, 132864, 134403, 134928, 135716,
    135728, 136084, 136096, 137540, 137632, 137876, 137904, 143780, 143808, 144004, 144016, 146676,
    146688, 147092, 147264, 147332, 147376, 150564, 150576, 154276, 154304, 154468, 154480, 154628,
    154640, 155572, 155632, 155652, 155728, 155876, 155888, 155924, 155936, 155972, 156000, 156036,
    156048, 156116, 156128, 156164, 156176, 156196, 156224, 156260, 156272, 156324, 156336, 156388,
    156416, 156548, 156592, 156676, 156688, 156708, 156720, 156804, 156992, 157172, 157200, 157236,
    157248, 157268, 157296, 157316, 157328, 157620, 157632, 157668, 157696, 157988, 158080, 158100,
    158112, 158132, 158160, 158212, 158240, 158324, 158336, 158372, 158400, 158468, 158496, 158676,
    158704, 158788, 158816, 158852, 158864, 158948, 158976, 158996, 159008, 159028, 159056, 159380,
    159408, 159492, 159584, 159604, 159664, 159700, 159712, 159780, 159792, 159828, 159840, 159876,
    159968, 159988, 160000, 160036, 160048, 160068, 160080, 160100, 160112, 160212, 160224, 160276,
    160288, 160388, 160400, 160564, 160592, 160836, 160848, 160884, 160896, 160964, 160976, 160996,
    161008, 161076, 161120, 161140, 161152, 161332, 161360, 162132, 162176, 162324, 162336, 162564,
    162576, 162804, 162816, 168772, 168800, 176212, 176256, 176564, 176592, 177412, 177424, 177492,
    177504, 184051, 184096, 186355, 186368, 187907, 188416, 197283, 197380, 197392, 197588, 197600,
    199059, 199088, 207220, 207232, 207252, 207264, 681715, 681776, 681795, 681952, 682467, 682496,
    683779, 683808, 688163, 688176, 688227, 688240, 688307, 688320, 688699, 688723, 688763, 688768,
    688835, 688848, 690187, 690208, 691019, 691267, 691296, 691715, 692000, 692211, 692224, 692835,
    692960, 693363, 693547, 693555, 693568, 693765, 694224, 694275, 694331, 694336, 694431, 694464,
    694527, 695091, 695115, 695139, 695211, 695235, 695275, 695299, 695312, 695823, 695891, 695904,
    695935, 696064, 696239, 696304, 696979, 697083, 697107, 697147, 697171, 697200, 697395, 697408,
    697539, 697563, 697568, 697871, 698112, 698143, 698176, 698287, 698288, 698307, 698320, 698351,
    698368, 699139, 699152, 699171, 699216, 699251, 699280, 699363, 699392, 699411, 699424, 699919,
    700091, 700099, 700139, 700160, 700251, 700259, 700272, 703503, 703920, 704059, 704083, 704107,
    704131, 704155, 704176, 704203, 704211, 704224, 883469, 883824, 883900, 884672, 1028579, 1028592,
    1040387, 1040640, 1040899, 1041152, 1044466, 1044480, 1047011, 1047040, 1048322, 1048512, 1056723, 1056736,
    1060355, 1060368, 1062755, 1062832, 1089551, 1089555, 1089600, 1089619, 1089648, 1089731, 1089807, 1089856,
    1089887, 1089920, 1089951, 1090400, 1090435, 1090480, 1090547, 1090560, 1093203, 1093232, 1102403, 1102464,
    1103507, 1103584, 1108659, 1108688, 1109923, 1110016, 1111139, 1111312, 1112099, 1112160, 1114123, 1114131,
    1114155, 1114160, 1115011, 1115248, 1115907, 1115920, 1115955, 1115984, 1116147, 1116203, 1116208, 1116939,
    1116979, 1117051, 1117075, 1117104, 1117145, 1117152, 1117219, 1117232, 1117401, 1117408, 1118211, 1118271,
    1118835, 1118923, 1118931, 1119056, 1119311, 1119323, 1119359, 1119360, 1120051, 1120064, 1120259, 1120299,
    1120304, 1121083, 1121123, 1121275, 1121283, 1121296, 1121321, 1121344, 1121427, 1121488, 1121515, 1121523,
    1121536, 1123019, 1123059, 1123115, 1123139, 1123200, 1123299, 1123312, 1123347, 1123360, 1125875, 1125899,
    1125939, 1126064, 1126403, 1126443, 1126464, 1127347, 1127376, 1127395, 1127419, 1127427, 1127451, 1127504,
    1127547, 1127568, 1127611, 1127635, 1127648, 1127795, 1127808, 1127979, 1128000, 1128035, 1128144, 1128195,
    1128272, 1128463, 1128608, 1128639, 1128640, 1128687, 1128688, 1128719, 1129312, 1129347, 1129371, 1129395,
    1129488, 1129507, 1129520, 1129555, 1129568, 1129587, 1129643, 1129648, 1129675, 1129699, 1129753, 1129763,
    1129776, 1130003, 1130032, 1131355, 1131395, 1131531, 1131555, 1131611, 1131619, 1131632, 1132003, 1132016,
    1133315, 1133339, 1133363, 1133467, 1133475, 1133499, 1133523, 1133547, 1133555, 1133595, 1133603, 1133632,
    1137395, 1137419, 1137443, 1137504, 1137547, 1137603, 1137643, 1137651, 1137680, 1138115, 1138144, 1139467,
    1139507, 1139643, 1139667, 1139691, 1139699, 1139728, 1141427, 1141451, 1141459, 1141483, 1141507, 1141632,
    1143251, 1143275, 1143283, 1143296, 1143331, 1143403, 1143411, 1143488, 1147595, 1147635, 1147787, 1147795,
    1147824, 1150991, 1151088, 1151135, 1151136, 1151183, 1151296, 1151327, 1151344, 1151375, 1151747, 1151771,
    1151840, 1151867, 1151888, 1151923, 1151993, 1152011, 1152025, 1152043, 1152051, 1152064, 1154331, 1154371,
    1154432, 1154467, 1154507, 1154563, 1154576, 1154635, 1154640, 1155087, 1155091, 1155263, 1155891, 1155995,
    1156000, 1156019, 1156080, 1156211, 1156224, 1156367, 1156371, 1156475, 1156499, 1156559, 1157193, 1157283,
    1157499, 1157507, 1157536, 1160707, 1160731, 1160739, 1160795, 1160803, 1160827, 1160832, 1164027, 1164035,
    1164144, 1164163, 1164267, 1164275, 1164288, 1165603, 1165952, 1165979, 1165987, 1166107, 1166115, 1166155,
    1166163, 1166192, 1168147, 1168240, 1168291, 1168304, 1168323, 1168352, 1168371, 1168489, 1168499, 1168512,
    1169579, 1169648, 1169667, 1169696, 1169723, 1169747, 1169771, 1169779, 1169792, 1175347, 1175387, 1175408,
    1175555, 1175593, 1175611, 1175631, 1175824, 1175855, 1176395, 1176419, 1176496, 1176555, 1176579, 1176624,
    1176995, 1177008, 1262338, 1262595, 1262608, 1262707, 1262944, 1446371, 1446571, 1446611, 1446656, 1486595,
    1486672, 1487619, 1487728, 1496637, 1496640, 1496701, 1496752, 1504499, 1504512, 1504539, 1505408, 1505523,
    1505584, 1506883, 1506896, 1507075, 1507104, 1821139, 1821168, 1821186, 1821248, 1896451, 1897184, 1897219,
    1897584, 1906259, 1906336, 1906387, 1906482, 1906611, 1906736, 1906771, 1906880, 1907363, 1907424, 1909795,
    1909840, 1941507, 1942384, 1942451, 1943248, 1943379, 1943392, 1943619, 1943632, 1943987, 1944064, 1944083,
    1944320, 1966083, 1966192, 1966211, 1966480, 1966515, 1966624, 1966643, 1966672, 1966691, 1966768, 1968371,
    1968384, 1970947, 1971056, 1977059, 1977072, 1978051, 1978112, 1986243, 1986304, 1990371, 1990400, 1994291,
    1994304, 1994339, 1994352, 1994467, 1994496, 1994579, 1994592, 2002179, 2002288, 2004035, 2004144, 2031684,
    2031696, 2032324, 2032384, 2033988, 2034176, 2034420, 2034448, 2034692, 2034704, 2034932, 2034960, 2035556,
    2035712, 2037508, 2037536, 2037732, 2037760, 2037988, 2038000, 2038036, 2038192, 2038500, 2039402, 2039808,
    2039828, 2040064, 2040228, 2040240, 2040564, 2040576, 2040612, 2040752, 2040772, 2040832, 2040980, 2041344,
    2041444, 2044448, 2044484, 2046272, 2046308, 2046336, 2046356, 2046400, 2046436, 2047760, 2047796, 2047840,
    2047860, 2047923, 2048004, 2052064, 2052084, 2053088, 2053268, 2053360, 2053380, 2053760, 2053876, 2053904,
    2053940, 2054064, 2054260, 2054272, 2054308, 2054368, 2054404, 2054416, 2054484, 2054512, 2054724, 2054752,
    2054788, 2054800, 2054932, 2054960, 2055108, 2055120, 2055204, 2055248, 2055444, 2055488, 2055620, 2055664,
    2055700, 2055712, 2055732, 2055744, 2055812, 2055824, 2055924, 2055936, 2055988, 2056000, 2056100, 2057472,
    2058244, 2059360, 2059444, 2059568, 2059604, 2059872, 2059924, 2059936, 2059956, 2060048, 2060084, 2060288,
    2063780, 2064384, 2064580, 2064640, 2065540, 2065664, 2065828, 2065920, 2066564, 2066688, 2067172, 2067200,
    2067396, 2067456, 2067492, 2067712, 2067860, 2068480, 2068676, 2069424, 2069444, 2069600, 2069620, 2072576,
    2073988, 2074112, 2074340, 2076672, 2080772, 2097120, 14680066, 14680579, 14682114, 14684163, 14688002, 14745600
  ];
  boundary_masks constant text := '0001000000010010000000100000000000000000000000000001000000010018000100000001001000010101100101100000000000000000000100000001111000010000000110101001110111111111000100000021001000010000000100100001000000011010000100000001111000014000000100180001000000010010';
  indic_linkers constant integer[] := array[2381, 2509, 2765, 2893, 3149, 3405, 4153, 6098, 6752, 6980, 7083, 43456, 43766, 68159, 69939, 70608, 71998, 72263, 72345, 73538];
  -- END GENERATED GRAPHEME DATA
  symbol text;
  code_point integer;
  category integer;
  previous_category integer;
  low integer;
  high integer;
  middle integer;
  cluster_count integer := 0;
  -- State bits: 1 unconditionally joins, 2 odd regional-indicator run,
  -- 4 pictograph before ZWJ, 8 Indic linker, 16 preceding pictograph, 32 Indic consonant.
  sequence_state integer := 1;
begin
  foreach symbol in array string_to_array(value, null) loop
    code_point := ascii(symbol);
    if code_point between 44032 and 55203 then
      -- Hangul syllables with a trailing consonant are LVT. The rest are LV.
      category := case when (code_point - 44032) % 28 = 0 then 7 else 8 end;
    else
      low := 1;
      high := cardinality(category_transitions);
      while low < high loop
        middle := (low + high + 1) / 2;
        if code_point < (category_transitions[middle] >> 4) then
          high := middle - 1;
        else
          low := middle;
        end if;
      end loop;
      category := category_transitions[low] & 15;
    end if;

    if previous_category is null
      or (sequence_state & substr(boundary_masks, previous_category * 16 + category + 1, 1)::integer) = 0 then
      cluster_count := cluster_count + 1;
      if cluster_count > max_length then return false; end if;
    end if;

    case category
      when 3 then -- Extend. A ZWNJ ends the Indic run.
        if (sequence_state & 32) = 0 or code_point = 8204 then
          sequence_state := sequence_state & 21;
        elsif (sequence_state & 8) <> 0 or code_point = any(indic_linkers) then
          sequence_state := (sequence_state & 21) | 40;
        else
          sequence_state := (sequence_state & 21) | 32;
        end if;
      when 4 then sequence_state := 17; -- Extended pictograph
      when 10 then sequence_state := (sequence_state & 2) # 3; -- Regional indicator
      when 14 then sequence_state := ((sequence_state & 16) >> 2) | (sequence_state & 41); -- ZWJ
      when 15 then sequence_state := 33; -- Indic consonant
      else sequence_state := 1;
    end case;
    previous_category := category;
  end loop;
  return cluster_count > 0;
end;
$function$;

revoke execute on function private.folder_name_within_limit(text, integer) from public, anon;

grant execute on function private.folder_name_within_limit(text, integer) to authenticated;

drop trigger folders_normalize_name on public.folders;

alter table public.folders drop constraint folders_name_length;

CREATE OR REPLACE FUNCTION private.normalize_folder_name()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  new.name := normalize(btrim(new.name,
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'), NFC);
  -- 기존 이름은 보존하고 생성·이름 변경 시에만 새 글자 수 기준을 적용한다.
  if new.kind = 'custom'
    and (tg_op = 'INSERT' or new.name is distinct from old.name or new.kind is distinct from old.kind)
    and not private.folder_name_within_limit(new.name, 30) then
    raise exception 'folder_name_length' using errcode = '23514',
      schema = 'public', table = 'folders', constraint = 'folders_name_length';
  end if;
  return new;
end;
$function$;

CREATE TRIGGER folders_normalize_name
  BEFORE INSERT OR UPDATE OF name, kind ON public.folders
  FOR EACH ROW
  EXECUTE FUNCTION private.normalize_folder_name();

CREATE OR REPLACE FUNCTION private.import_csv (
  request_id  uuid,
  import_plan jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  current_user_id uuid := (select auth.uid());
  job_id bigint;
  saved_result jsonb;
  mapping jsonb;
  item jsonb;
  entry jsonb;
  source_name text;
  final_name text;
  stored_folder_name text;
  target_folder_id bigint;
  target_product_id bigint;
  folder_ids jsonb := '{}'::jsonb;
  existing_folder_ids jsonb;
  folder_errors jsonb := '{}'::jsonb;
  folder_warnings jsonb[] := '{}'::jsonb[];
  excluded jsonb[] := '{}'::jsonb[];
  total integer;
  imported integer := 0;
  duplicate_total integer := 0;
  failed_total integer := 0;
  price_value integer;
  saved_time timestamptz;
  input_error text;
  restriction_labels text[];
  failure_reason public.import_fail_reason;
  was_duplicate boolean;
begin
  perform private.assert_account_access();
  if current_user_id is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if import_plan->>'userId' is distinct from current_user_id::text then
    raise exception 'account_changed' using errcode = '42501';
  end if;
  if request_id is null or jsonb_typeof(import_plan) is distinct from 'object'
    or jsonb_typeof(import_plan->'products') is distinct from 'array'
    or jsonb_typeof(import_plan->'folderMappings') is distinct from 'array'
    or jsonb_typeof(import_plan->'failures') is distinct from 'array'
    or jsonb_typeof(import_plan->'duplicates') is distinct from 'array'
    or coalesce(import_plan->>'totalCount', '') !~ '^[0-9]{1,8}$' then
    raise exception 'invalid_import_plan' using errcode = '22023';
  end if;
  total := (import_plan->>'totalCount')::integer;
  if total <> jsonb_array_length(import_plan->'products')
    + jsonb_array_length(import_plan->'failures') + jsonb_array_length(import_plan->'duplicates') then
    raise exception 'invalid_import_plan' using errcode = '22023';
  end if;

  -- 일반 폴더 생성의 한도 트리거와 같은 행을 잠가 두 Import가 동시에 50개를 넘지 않게 한다.
  perform 1 from public.profiles where id = current_user_id for update;
  if not found then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select j.result into saved_result from public.import_jobs j
  where j.user_id = current_user_id and j.request_id = import_csv.request_id;
  if found then
    return saved_result;
  end if;
  -- 상품을 먼저, 폴더를 나중에 id 순으로 잠가 소장 처리와 교착하지 않게 한다.
  perform p.id from public.products p
  where p.user_id = current_user_id
    and p.url in (select value->>'url' from jsonb_array_elements(import_plan->'products'))
  order by p.id for update;
  perform f.id from public.folders f where f.user_id = current_user_id order by f.id for update;
  insert into public.import_jobs (user_id, request_id, total_count)
  values (current_user_id, request_id, total) returning id into job_id;
  select coalesce(jsonb_object_agg(f.name, f.id), '{}') into existing_folder_ids
  from public.folders f where f.user_id = current_user_id and f.kind = 'custom';

  for mapping in select value from jsonb_array_elements(import_plan->'folderMappings') loop
    source_name := mapping->>'sourceName';
    final_name := mapping->>'folderName';
    if source_name is null or btrim(source_name) = '' or source_name <> normalize(btrim(source_name), NFC)
      or final_name is null or final_name = '' or final_name <> normalize(btrim(final_name), NFC)
      or final_name = '나의 소장템'
      or (mapping ? 'reuseExisting' and jsonb_typeof(mapping->'reuseExisting') <> 'boolean')
      or folder_ids ? source_name or folder_errors ? source_name then
      raise exception 'invalid_folder_mapping' using errcode = '22023';
    end if;
    -- 이전 Import에서 잘라 만든 이름보다 보존된 원본 버킷명을 먼저 확인한다.
    select f.id, f.name into target_folder_id, stored_folder_name from public.folders f
    where f.user_id = current_user_id and f.kind = 'custom' and f.csv_source_name = source_name;
    if found then
      if final_name <> stored_folder_name then
        raise exception 'csv_folder_conflict' using errcode = '40001';
      end if;
      folder_ids := folder_ids || jsonb_build_object(source_name, target_folder_id);
      continue;
    end if;
    if existing_folder_ids ? source_name then
      target_folder_id := (existing_folder_ids->>source_name)::bigint;
      if final_name <> source_name then
        raise exception 'csv_folder_conflict' using errcode = '40001';
      end if;
      folder_ids := folder_ids || jsonb_build_object(source_name, target_folder_id);
      continue;
    end if;
    -- 기존 폴더는 현재 표시 이름을 재사용하고, CSV에서 새로 만드는 이름만 7자로 제한한다.
    if mapping->'reuseExisting' = 'true'::jsonb then
      raise exception 'csv_folder_conflict' using errcode = '40001';
    end if;
    if not private.folder_name_within_limit(final_name, 7) then
      raise exception 'invalid_folder_mapping' using errcode = '22023';
    end if;
    -- 조회 뒤 다른 요청이 같은 후보 이름을 만들었으면 클라이언트가 최신 목록으로 다시 계산한다.
    if exists (select 1 from public.folders where user_id = current_user_id and name = final_name) then
      raise exception 'csv_folder_conflict' using errcode = '40001';
    end if;
    if (select count(*) from public.folders where user_id = current_user_id and kind = 'custom') >= 50 then
      folder_errors := folder_errors || jsonb_build_object(source_name, 'FOLDER_LIMIT_EXCEEDED');
      continue;
    end if;
    begin
      insert into public.folders (user_id, name, csv_source_name) values (current_user_id, final_name, source_name)
      returning id into target_folder_id;
      folder_ids := folder_ids || jsonb_build_object(source_name, target_folder_id);
    exception
      when unique_violation then
        raise exception 'csv_folder_conflict' using errcode = '40001';
      when check_violation then
        folder_errors := folder_errors || jsonb_build_object(source_name, 'FOLDER_SAVE_FAILED');
    end;
  end loop;

  for entry in select value from jsonb_array_elements(import_plan->'failures') loop
    perform private.report_csv_import_progress(imported + duplicate_total + failed_total, total);
    if coalesce(entry->>'rowNumber', '') !~ '^[0-9]{1,8}$' or (entry->>'rowNumber')::integer < 2
      or jsonb_typeof(entry->'productName') is distinct from 'string' or entry->>'reason' is null then
      raise exception 'invalid_import_plan' using errcode = '22023';
    end if;
    failure_reason := (entry->>'reason')::public.import_fail_reason;
    if failure_reason in ('FOLDER_LIMIT_EXCEEDED', 'FOLDER_SAVE_FAILED') then
      raise exception 'invalid_import_plan' using errcode = '22023';
    end if;
    insert into public.import_failures (job_id, user_id, row_number, product_name, reason)
    values (job_id, current_user_id, (entry->>'rowNumber')::integer, entry->>'productName', failure_reason);
    excluded := array_append(excluded, entry || jsonb_build_object('kind', 'failed'));
    failed_total := failed_total + 1;
  end loop;
  for entry in select value from jsonb_array_elements(import_plan->'duplicates') loop
    perform private.report_csv_import_progress(imported + duplicate_total + failed_total, total);
    if coalesce(entry->>'rowNumber', '') !~ '^[0-9]{1,8}$' or (entry->>'rowNumber')::integer < 2
      or jsonb_typeof(entry->'productName') is distinct from 'string' then
      raise exception 'invalid_import_plan' using errcode = '22023';
    end if;
    excluded := array_append(excluded, entry || jsonb_build_object('kind', 'duplicate', 'reason', 'DUPLICATE'));
    duplicate_total := duplicate_total + 1;
  end loop;

  for item in select value from jsonb_array_elements(import_plan->'products') loop
    perform private.report_csv_import_progress(imported + duplicate_total + failed_total, total);
    if coalesce(item->>'rowNumber', '') !~ '^[0-9]{1,8}$' or (item->>'rowNumber')::integer < 2
      or jsonb_typeof(item->'sourceFolderNames') is distinct from 'array'
      or jsonb_typeof(item->'isOwned') is distinct from 'boolean' then
      raise exception 'invalid_import_plan' using errcode = '22023';
    end if;
    -- 잘못된 선택 가격은 상품 행을 버리지 않는다. products의 integer 범위도 넘기지 않는다.
    price_value := null;
    if coalesce(item->>'price', '') ~ '^[0-9]{1,10}$' then
      if (item->>'price')::numeric <= 2147483647 then price_value := (item->>'price')::integer; end if;
    end if;
    input_error := private.product_input_error(item->>'url', item->>'name', item->>'brand', price_value);
    select coalesce(array_agg(value), '{}') into restriction_labels
      from jsonb_array_elements_text(coalesce(item->'restrictionLabels', '[]'::jsonb));
    if private.is_restricted_product(item->>'name', restriction_labels) then
      input_error := 'restricted_product';
    end if;
    if input_error is null and ((item->>'url') ~ '[[:space:]]'
      or (item->>'url') !~* '^https://[^/?#[:space:]]+') then input_error := 'invalid_url'; end if;
    begin
      saved_time := (item->>'savedAt')::timestamptz;
      if saved_time is null or not isfinite(saved_time) or saved_time > now() then
        input_error := 'invalid_date';
      end if;
    exception when invalid_datetime_format or datetime_field_overflow then
      input_error := 'invalid_date';
    end;
    if input_error is not null then
      failure_reason := case input_error
        when 'invalid_url' then 'INVALID_PRODUCT_URL'::public.import_fail_reason
        when 'name_required' then 'EMPTY_PRODUCT_NAME'::public.import_fail_reason
        when 'restricted_product' then 'RESTRICTED_PRODUCT'::public.import_fail_reason
        else 'INVALID_PRODUCT_DATA'::public.import_fail_reason end;
      insert into public.import_failures (job_id, user_id, row_number, product_name, reason)
      values (job_id, current_user_id, (item->>'rowNumber')::integer, item->>'name', failure_reason);
      excluded := array_append(excluded, jsonb_build_object(
        'rowNumber', item->'rowNumber', 'productName', coalesce(item->>'name', ''), 'kind', 'failed', 'reason', failure_reason));
      failed_total := failed_total + 1;
      continue;
    end if;

    insert into public.products (user_id, url, name, brand, price, saved_at, restriction_labels)
    values (current_user_id, item->>'url', item->>'name', item->>'brand', price_value, saved_time, restriction_labels)
    on conflict on constraint products_user_id_url_key do nothing
    returning id into target_product_id;
    was_duplicate := target_product_id is null;
    if was_duplicate then
      select p.id into target_product_id from public.products p
      where p.user_id = current_user_id and p.url = item->>'url' for update;
      if not found then raise exception 'csv_product_conflict' using errcode = '40001'; end if;
      excluded := array_append(excluded, jsonb_build_object(
        'rowNumber', item->'rowNumber', 'productName', item->>'name', 'kind', 'duplicate', 'reason', 'DUPLICATE'));
      duplicate_total := duplicate_total + 1;
    else
      imported := imported + 1;
    end if;
    if (item->>'isOwned')::boolean then perform private.set_owned(target_product_id, true); end if;
    for source_name in select distinct value from jsonb_array_elements_text(item->'sourceFolderNames') loop
      if not (folder_ids ? source_name or folder_errors ? source_name) then
        raise exception 'invalid_folder_mapping' using errcode = '22023';
      end if;
      if folder_ids ? source_name then
        begin
          insert into public.product_folders (product_id, folder_id, user_id)
          values (target_product_id, (folder_ids->>source_name)::bigint, current_user_id)
          on conflict do nothing;
          continue;
        exception when foreign_key_violation then
          -- 일반 폴더가 동시에 삭제되어도 이미 저장한 상품은 ALL에 남긴다.
          failure_reason := 'FOLDER_SAVE_FAILED';
        end;
      else
        failure_reason := (folder_errors->>source_name)::public.import_fail_reason;
      end if;
      insert into public.import_failures (job_id, user_id, row_number, product_name, source_folder_name, reason)
      values (job_id, current_user_id, (item->>'rowNumber')::integer, item->>'name', source_name, failure_reason);
      folder_warnings := array_append(folder_warnings, jsonb_build_object(
        'rowNumber', item->'rowNumber', 'productName', item->>'name', 'sourceFolderName', source_name, 'reason', failure_reason));
    end loop;
  end loop;

  saved_result := jsonb_build_object('importedCount', imported, 'excludedProducts', excluded, 'folderFailures', folder_warnings);
  update public.import_jobs j set status = 'completed', success_count = imported, failed_count = failed_total,
    duplicate_count = duplicate_total, result = saved_result, finished_at = clock_timestamp()
  where j.id = job_id;
  return saved_result;
end;
$function$;
