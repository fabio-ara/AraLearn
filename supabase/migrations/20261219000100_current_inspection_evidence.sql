begin;
set local lock_timeout = '5s';

-- O parecer corrente tem seis dimensões. Um juízo suficiente cita texto
-- efetivamente apresentado no próprio alvo: na Unidade, apenas o conteúdo,
-- a resposta e os retornos daquela Unidade; na Explicação, apenas o seu
-- conteúdo e os seus retornos. Título, plano, citações e texto de Unidades
-- não fundamentam um juízo positivo da Explicação.
--
-- Relatórios, recibos e leituras anteriores permanecem armazenados sem
-- conversão. A leitura, a triagem e o percurso exigem uma nova revisão
-- quando falta o contrato corrente, mesmo se a base continuar idêntica.

create or replace function private.valid_course_ai_inspection_report_v1(p_report jsonb)
returns boolean language plpgsql immutable set search_path=pg_catalog as $function$
declare item jsonb; check_item jsonb; quote jsonb; dimensions text[] := '{}';
begin
  if jsonb_typeof(p_report) is distinct from 'object' or
    not p_report ?& array['summary','outcome','findings','checks'] or
    p_report-array['summary','outcome','findings','checks']<>'{}'::jsonb or
    jsonb_typeof(p_report->'summary') is distinct from 'string' or
    char_length(btrim(p_report->>'summary')) not between 1 and 2000 or
    p_report->>'summary' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' or
    jsonb_typeof(p_report->'outcome') is distinct from 'string' or
    p_report->>'outcome' not in('consistent','needs_attention','human_preference_retained') or
    jsonb_typeof(p_report->'findings') is distinct from 'array' or
    jsonb_typeof(p_report->'checks') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_report->'findings')>20 or jsonb_array_length(p_report->'checks')<>6 or
    p_report->>'outcome'='needs_attention' and jsonb_array_length(p_report->'findings')=0 or
    p_report->>'outcome'='consistent' and jsonb_array_length(p_report->'findings')<>0 then return false; end if;
  for item in select value from jsonb_array_elements(p_report->'findings') loop
    if jsonb_typeof(item)<>'string' or char_length(btrim(item#>>'{}')) not between 1 and 1000 or
      item#>>'{}' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then return false; end if;
  end loop;
  for check_item in select value from jsonb_array_elements(p_report->'checks') loop
    if jsonb_typeof(check_item)<>'object' or not check_item ?& array['dimension','result','reason','evidence'] or
      check_item-array['dimension','result','reason','evidence']<>'{}'::jsonb or
      jsonb_typeof(check_item->'dimension') is distinct from 'string' or
      check_item->>'dimension' not in('alignment','evidence','representation','feedback','sufficiency','configuration') or
      check_item->>'dimension'=any(dimensions) or
      jsonb_typeof(check_item->'result') is distinct from 'string' or
      check_item->>'result' not in('sufficient','insufficient','not_applicable') or
      jsonb_typeof(check_item->'reason')<>'string' or char_length(btrim(check_item->>'reason')) not between 1 and 1000 or
      check_item->>'reason' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' or
      jsonb_typeof(check_item->'evidence') is distinct from 'array' then return false; end if;
    if check_item->>'result'='insufficient' and p_report->>'outcome'<>'needs_attention' or
      jsonb_array_length(check_item->'evidence') not between 1 and 6 then return false; end if;
    for quote in select value from jsonb_array_elements(check_item->'evidence') loop
      if jsonb_typeof(quote)<>'string' or char_length(btrim(quote#>>'{}')) not between 1 and 500 or
        quote#>>'{}' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then return false; end if;
    end loop;
    dimensions:=array_append(dimensions,check_item->>'dimension');
  end loop;
  return cardinality(dimensions)=6;
end $function$;

create or replace function private.complete_course_ai_inspection_report_v1(p_report jsonb)
returns boolean language sql immutable set search_path=pg_catalog as $function$
  select coalesce(private.valid_course_ai_inspection_report_v1(p_report),false)
$function$;

create or replace function private.course_pedagogical_report_grounded_v1(p_report jsonb,p_basis jsonb)
returns boolean language sql immutable set search_path=pg_catalog as $function$
with recursive target_units as materialized (
  select case p_basis->>'targetKind'
    when 'study_unit' then coalesce((
      select jsonb_agg(u.value->'content')
      from jsonb_array_elements(coalesce(p_basis->'studyUnits','[]'::jsonb)) u(value)
      where u.value->>'id'=p_basis->>'targetId'),'[]'::jsonb)
    else '[]'::jsonb end units
), explanation as materialized (
  select case when p_basis->>'targetKind'='microsequence_explanation'
    then coalesce(p_basis->'microsequence'->'explanation','null'::jsonb)
    else 'null'::jsonb end content
), roots as (
  select c.value->'data' node
    from target_units cross join lateral jsonb_array_elements(target_units.units) u(value)
    cross join lateral jsonb_array_elements(coalesce(u.value->'content','[]'::jsonb)) c(value)
  union all select u.value->'response'->'data'
    from target_units cross join lateral jsonb_array_elements(target_units.units) u(value)
  union all select f.value->'data'
    from target_units cross join lateral jsonb_array_elements(target_units.units) u(value)
    cross join lateral jsonb_array_elements(coalesce(u.value->'feedback','[]'::jsonb)) f(value)
  union all select c.value->'data'
    from explanation cross join lateral jsonb_array_elements(
      case when jsonb_typeof(explanation.content)='object'
        then coalesce(explanation.content->'content','[]'::jsonb) else '[]'::jsonb end) c(value)
  union all select f.value->'data'
    from explanation cross join lateral jsonb_array_elements(
      case when jsonb_typeof(explanation.content)='object'
        then coalesce(explanation.content->'feedback','[]'::jsonb) else '[]'::jsonb end) f(value)
), walked as (
  select r.node value from roots r
  union all
  select child.value from walked w cross join lateral (
    select e.value from jsonb_each(
        case when jsonb_typeof(w.value)='object' then w.value else '{}'::jsonb end) e(key,value)
      where e.key<>all(array['answer','acceptedAnswers','distractors','answerIds','id',
        'targetInstanceId','targetPath','misconceptionId','correct',
        'selectionMode','selectionCriterion','kind','responseMode'])
    union all
    select a.value from jsonb_array_elements(
        case when jsonb_typeof(w.value)='array' then w.value else '[]'::jsonb end) a(value)
  ) child
), presented as materialized (
  select coalesce(jsonb_agg(distinct s.v),'[]'::jsonb) strings from (
    select w.value#>>'{}' v from walked w where jsonb_typeof(w.value)='string'
  ) s(v) where btrim(v)<>''
), presented_norm as materialized (
  select distinct lower(regexp_replace(btrim(normalize(p.v)),'\s+',' ','g')) np
  from presented cross join lateral jsonb_array_elements_text(presented.strings) p(v)
  where btrim(p.v)<>''
), hidden_gap as materialized (
  select distinct lower(regexp_replace(btrim(normalize(v.value)),'\s+',' ','g')) nh
  from target_units cross join lateral jsonb_array_elements(target_units.units) u(value)
    cross join lateral (
      select case when u.value->'response'->>'package'='aralearn.response.gap'
          and jsonb_typeof(u.value->'response'->'data'->'blanks')='array'
        then u.value->'response'->'data'->'blanks' else '[]'::jsonb end blanks
    ) response
    cross join lateral jsonb_array_elements(response.blanks) b(value)
    cross join lateral (
      select b.value->>'answer' value
      union all
      select jsonb_array_elements_text(case when jsonb_typeof(b.value->'acceptedAnswers')='array'
        then b.value->'acceptedAnswers' else '[]'::jsonb end)
    ) v
  where v.value is not null and btrim(v.value)<>''
), leaf_norm as materialized (
  select distinct lower(regexp_replace(btrim(normalize(s.value#>>'{}')),'\s+',' ','g')) nl
  from jsonb_path_query(coalesce(p_basis,'{}'::jsonb),'strict $.** ? (@.type() == "string")') s(value)
), quote_norm as materialized (
  select distinct lower(regexp_replace(btrim(normalize(q.quote)),'\s+',' ','g')) nq
  from jsonb_array_elements(coalesce(p_report->'checks','[]'::jsonb)) c(value)
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(c.value->'evidence')='array'
      then c.value->'evidence' else '[]'::jsonb end) q(quote)
)
select p_basis is not null and jsonb_typeof(p_basis)='object'
  and coalesce(p_report is not null and jsonb_typeof(p_report->'checks')='array',false)
  and not exists(
    select 1 from quote_norm nq
    where not exists(select 1 from leaf_norm nl where position(nq.nq in nl.nl)>0))
  and not exists(
    select 1
    from jsonb_array_elements(coalesce(p_report->'checks','[]'::jsonb)) c(value)
    where c.value->>'result'='sufficient'
      and not exists(
        select 1
        from jsonb_array_elements_text(case when jsonb_typeof(c.value->'evidence')='array'
          then c.value->'evidence' else '[]'::jsonb end) q(quote)
        cross join presented_norm pn
        where position(lower(regexp_replace(btrim(normalize(q.quote)),'\s+',' ','g')) in pn.np)>0
          and not exists(select 1 from hidden_gap hg
            where hg.nh=lower(regexp_replace(btrim(normalize(q.quote)),'\s+',' ','g')))))
$function$;

revoke all on function private.valid_course_ai_inspection_report_v1(jsonb),
  private.complete_course_ai_inspection_report_v1(jsonb),
  private.course_pedagogical_report_grounded_v1(jsonb,jsonb)
  from public,anon,authenticated,service_role;

-- A leitura focal e o percurso usam a mesma regra sobre a base já calculada.
create or replace function private.current_course_ai_inspection_v1(p_inspection jsonb,p_hash text)
returns boolean language sql immutable set search_path=pg_catalog as $function$
  select case when p_inspection->>'basisHash'=p_hash
    and not p_inspection ? 'legacyBasisHash'
    and p_inspection->>'evidenceContract'='current-inspection-evidence-v1'
    and jsonb_typeof(p_inspection->'inspectedAt')='string'
    then private.complete_course_ai_inspection_report_v1(p_inspection->'report')
    else false end
$function$;

create or replace function private.course_ai_inspection_state_of_hash_v1(
  p_course_id uuid,p_target_kind text,p_target_id text,p_hash text
)
returns jsonb language sql stable security definer set search_path=pg_catalog as $function$
  select case when private.current_course_ai_inspection_v1(e.ai_inspection,p_hash)
    then jsonb_build_object('state','current','basisHash',p_hash,
      'inspectedAt',e.ai_inspection->'inspectedAt','report',e.ai_inspection->'report')
    else jsonb_build_object('state','pending','basisHash',p_hash) end
  from private.course_entities e
  where e.course_id=p_course_id and e.entity_id=p_target_id
    and e.entity_type=case p_target_kind when 'study_unit' then 'study_unit'
      when 'microsequence_explanation' then 'microsequence' end
$function$;
revoke all on function private.current_course_ai_inspection_v1(jsonb,text),
  private.course_ai_inspection_state_of_hash_v1(uuid,text,text,text)
  from public,anon,authenticated,service_role;

create or replace function private.guard_course_ai_inspection_v1() returns trigger
language plpgsql security definer set search_path=pg_catalog as $function$
declare kind text; computed jsonb;
begin
  if new.content ?| array['aiInspection','ai_inspection','inspectionReport','inspectedBasisHash'] then
    raise exception 'Inspeção não pertence ao conteúdo editável.' using errcode='42501'; end if;
  if tg_op='INSERT' then
    if new.ai_inspection is not null then raise exception 'Inspeção não pode ser importada.' using errcode='42501'; end if;
    if new.entity_type in('microsequence','study_unit') then new.ai_inspection:='{}'::jsonb; end if;
  elsif new.ai_inspection is distinct from old.ai_inspection then
    if current_setting('aralearn.ai_inspection_write',true) is distinct from 'semantic-inspection-command'
      or new.entity_type not in('microsequence','study_unit')
      or jsonb_typeof(new.ai_inspection) is distinct from 'object' then
      raise exception 'Parecer de inspeção protegido.' using errcode='42501';
    end if;
    kind:=case new.entity_type when 'study_unit' then 'study_unit'
      when 'microsequence' then 'microsequence_explanation' end;
    computed:=private.course_ai_inspection_payload_v1(new.course_id,kind,new.entity_id);
    if not private.current_course_ai_inspection_v1(new.ai_inspection,computed->>'basisHash') then
      raise exception 'Parecer de inspeção protegido.' using errcode='42501';
    end if;
    if not private.course_pedagogical_report_grounded_v1(new.ai_inspection->'report',computed->'pedagogicalBasis') then
      raise exception 'Parecer de inspeção protegido.' using errcode='42501';
    end if;
  end if;
  return new;
end $function$;

-- O comando exige a base lida. Uma repetição exige também o mesmo parecer
-- e a mesma data de inspeção que deram origem ao recibo compacto.
create or replace function private.require_course_ai_inspection_match_v1(
  p_state jsonb,p_expected_basis_hash text,p_report jsonb default null,p_receipt_state jsonb default null
) returns void language plpgsql immutable set search_path=pg_catalog as $function$
begin
  if p_state->>'basisHash' is distinct from p_expected_basis_hash
    or p_report is not null and (p_state->>'state' is distinct from 'current'
      or p_state->'report' is distinct from p_report or p_state-'report' is distinct from p_receipt_state) then
    raise exception 'A base ou o parecer mudou. Releia o alvo e faça uma nova revisão.' using errcode='PT409';
  end if;
end $function$;

-- As duas entradas de repetição conferem a tentativa e o estado vigente.
-- Um recibo compacto nunca reconstrói um parecer a partir do pedido.
create or replace function private.course_ai_inspection_request_v1(
  p_actor_id uuid,p_course_id uuid,p_target_kind text,p_target_id text,
  p_expected_basis_hash text,p_report jsonb,p_request_id text,
  out request_digest text,out replay jsonb
) returns record language plpgsql set search_path=pg_catalog as $function$
declare receipt private.course_change_receipts%rowtype; state jsonb;
begin
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if p_expected_basis_hash is null or p_expected_basis_hash !~ '^[a-f0-9]{64}$'
    or not private.complete_course_ai_inspection_report_v1(p_report)
    or p_request_id is null or p_request_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' then
    raise exception 'Parecer de inspeção inválido.' using errcode='22023'; end if;
  request_digest:=private.course_source_json_hash_v1(jsonb_build_object('evidenceContract','current-inspection-evidence-v1',
    'targetKind',p_target_kind,'targetId',p_target_id,'basisHash',p_expected_basis_hash,'report',p_report));
  perform pg_advisory_xact_lock(hashtextextended('course-change-request:'||p_actor_id::text||':'||p_request_id,0));
  select * into receipt from private.course_change_receipts where actor_id=p_actor_id and request_id=p_request_id;
  if not found then return; end if;
  if receipt.operation<>'record_ai_inspection' or receipt.course_id<>p_course_id or receipt.request_hash<>request_digest then
    raise exception 'Identidade de inspeção incompatível.' using errcode='23514'; end if;
  state:=private.course_ai_inspection_state_v1(p_course_id,p_target_kind,p_target_id);
  perform private.require_course_ai_inspection_match_v1(state,p_expected_basis_hash,p_report,receipt.result->'inspection');
  replay:=receipt.result||jsonb_build_object('inspection',state,'idempotent',true);
end $function$;
revoke all on function private.require_course_ai_inspection_match_v1(jsonb,text,jsonb,jsonb),
  private.course_ai_inspection_request_v1(uuid,uuid,text,text,text,jsonb,text)
  from public,anon,authenticated,service_role;

create or replace function private.record_course_ai_inspection_v1(p_actor_id uuid,p_course_id uuid,p_target_kind text,
  p_target_id text,p_expected_basis_hash text,p_report jsonb,p_request_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare hash text; payload jsonb; previous jsonb; setting text; changed boolean;
begin
  select request_digest,replay into hash,payload from private.course_ai_inspection_request_v1(
    p_actor_id,p_course_id,p_target_kind,p_target_id,p_expected_basis_hash,p_report,p_request_id);
  if payload is not null then return payload; end if;
  perform pg_advisory_xact_lock(hashtextextended('course-row:'||p_course_id::text,0));
  perform 1 from public.courses where id=p_course_id for update;
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  payload:=private.course_ai_inspection_payload_v1(p_course_id,p_target_kind,p_target_id);
  perform private.require_course_ai_inspection_match_v1(payload->'inspection',p_expected_basis_hash);
  if not private.course_pedagogical_report_grounded_v1(p_report,payload->'pedagogicalBasis') then
    raise exception 'O parecer precisa citar trechos apresentados no alvo lido.' using errcode='22023';
  end if;
  select ai_inspection into previous from private.course_entities where course_id=p_course_id and entity_id=p_target_id
    and entity_type=case when p_target_kind='study_unit' then 'study_unit' else 'microsequence' end for update;
  changed:=not private.current_course_ai_inspection_v1(previous,p_expected_basis_hash)
    or previous->'report' is distinct from p_report;
  if changed then
    setting:=coalesce(current_setting('aralearn.ai_inspection_write',true),'');
    perform set_config('aralearn.ai_inspection_write','semantic-inspection-command',true);
    update private.course_entities set ai_inspection=jsonb_build_object('basisHash',p_expected_basis_hash,
      'evidenceContract','current-inspection-evidence-v1',
      'inspectedAt',statement_timestamp(),'inspectedBy',p_actor_id,'report',p_report)
      where course_id=p_course_id and entity_id=p_target_id
        and entity_type=case when p_target_kind='study_unit' then 'study_unit' else 'microsequence' end;
    perform set_config('aralearn.ai_inspection_write',setting,true);
    update public.courses set revision=revision+1,updated_at=clock_timestamp() where id=p_course_id;
  end if;
  payload:=(private.course_ai_inspection_payload_v1(p_course_id,p_target_kind,p_target_id)-'pedagogicalBasis')||jsonb_build_object(
    'contract','aralearn.course-ai-inspection-change.v1','changed',changed,'idempotent',false);
  insert into private.course_change_receipts(actor_id,request_id,operation,course_id,request_hash,result)
    values(p_actor_id,p_request_id,'record_ai_inspection',p_course_id,hash,payload#-'{inspection,report}');
  return payload;
end
$function$;

create or replace function public.get_course_ai_inspection_receipt_for_actor_v1(p_actor_id uuid,p_course_id uuid,p_target_kind text,
  p_target_id text,p_expected_basis_hash text,p_report jsonb,p_request_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
begin
  perform private.require_service_role();
  return (select replay from private.course_ai_inspection_request_v1(
    p_actor_id,p_course_id,p_target_kind,p_target_id,p_expected_basis_hash,p_report,p_request_id));
end
$function$;
revoke all on function private.record_course_ai_inspection_v1(uuid,uuid,text,text,text,jsonb,text),
  public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.get_course_ai_inspection_receipt_for_actor_v1(uuid,uuid,text,text,text,jsonb,text)
  to service_role;

-- Recibos antigos podem conter a base e o parecer integrais. A consulta
-- genérica não recebe o parecer necessário para validar a tentativa.
create or replace function public.get_course_change_receipt_for_actor_v1(p_actor_id uuid,p_course_id uuid,
  p_operation text,p_request_id text,p_request_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare v_receipt private.course_change_receipts%rowtype;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if nullif(btrim(p_operation),'') is null or p_operation='record_ai_inspection'
    or p_request_id is null or p_request_id!~'^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
    or p_request_hash is null or p_request_hash!~'^[a-f0-9]{64}$' then
    raise exception 'A tentativa de escrita é inválida.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course-change-request:'||p_actor_id::text||':'||p_request_id,0));
  select * into v_receipt from private.course_change_receipts where actor_id=p_actor_id
    and request_id=p_request_id and expires_at>statement_timestamp();
  if not found then return jsonb_build_object('status','absent'); end if;
  if v_receipt.course_id is distinct from p_course_id or v_receipt.operation is distinct from p_operation
    or v_receipt.request_hash is distinct from p_request_hash then
    raise exception 'A tentativa pertence a outra alteração.' using errcode='23514';
  end if;
  return jsonb_build_object('status','confirmed','result',v_receipt.result||jsonb_build_object('idempotent',true));
end $function$;
revoke all on function public.get_course_change_receipt_for_actor_v1(uuid,uuid,text,text,text)
  from public,anon,authenticated;
grant execute on function public.get_course_change_receipt_for_actor_v1(uuid,uuid,text,text,text) to service_role;

create or replace function private.course_ai_inspection_pending_v1(p_course_id uuid,p_target_kind text,p_target_id text)
returns boolean language sql stable security definer set search_path=pg_catalog as $function$
  select s->>'state' is distinct from 'current' or s#>>'{report,outcome}' is distinct from 'consistent'
  from (select private.course_ai_inspection_state_v1(p_course_id,p_target_kind,p_target_id) s) state
$function$;
revoke all on function private.course_ai_inspection_pending_v1(uuid,text,text),
  private.guard_course_ai_inspection_v1() from public,anon,authenticated,service_role;

-- O cache guarda apenas as bases. Vincular o caminho ao contrato invalida
-- referências e leituras anteriores sem alterar o histórico nem refazer o cache.
create or replace function private.course_learner_pass_snapshot_v1(
  p_actor_id uuid,p_course_id uuid,p_scope_kind text,p_scope_id text,p_warm boolean,
  out result jsonb,out input_hash text,out updated_hashes jsonb
) returns record language plpgsql stable security definer set search_path=pg_catalog as $function$
declare cached jsonb;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  input_hash:=private.course_learner_pass_input_hash_v1(p_course_id);
  select b.hashes into cached from private.course_learner_pass_basis_cache b
    where b.course_id=p_course_id and b.input_hash=course_learner_pass_snapshot_v1.input_hash;
  cached:=coalesce(cached,'{}');

  with recursive micros as materialized (
    select q.entity_id mid, q.content, q.position qp,l.position lp,m.position mp,
      l.entity_id lid,m.entity_id modid,
      case p_scope_kind when 'course' then true when 'module' then m.entity_id=p_scope_id
        when 'lesson' then l.entity_id=p_scope_id when 'didactic_microsequence' then q.entity_id=p_scope_id
        when 'authoring_part' then exists(select 1 from private.course_authoring_part_didactic_microsequences a
          where a.course_id=p_course_id and a.didactic_microsequence_id=q.entity_id and a.authoring_part_id::text=p_scope_id)
        else false end focused
    from private.course_entities q
    join private.course_entities l on l.course_id=q.course_id and l.entity_type='lesson' and l.entity_id=q.parent_id
    join private.course_entities m on m.course_id=l.course_id and m.entity_type='module' and m.entity_id=l.parent_id
    where q.course_id=p_course_id and q.entity_type='microsequence'
  ), dependencies(mid,dep) as (
    select mid,mid from micros
    union select d.mid,link.id from dependencies d join micros q on q.mid=d.dep
      cross join lateral jsonb_array_elements_text(coalesce(q.content->'dependsOn','[]')) link(id)
  ), targets as materialized (
    select q.*,u.entity_id tid,u.position up,'study_unit' kind from micros q join private.course_entities u
      on u.course_id=p_course_id and u.entity_type='study_unit' and u.parent_id=q.mid
    union all select q.*,mid,null::integer,'microsequence_explanation' from micros q
      where jsonb_typeof(q.content->'explanation')='object'
  ), ordered as materialized (
    select t.*,row_number() over(order by mp,modid,lp,lid,qp,mid,up nulls last,tid) ordinal,
      kind||':'||tid cache_key
    from targets t
  ), missing as materialized (
    select cache_key,kind,tid,ordinal from ordered where not (cached ? cache_key)
  ), batch as materialized (
    select * from missing order by ordinal limit case when p_warm then 16 end
  ), fresh as materialized (
    select cache_key,private.course_ai_inspection_basis_hash_v1(p_course_id,kind,tid) basis from batch
  ), progress as materialized (
    select (select count(*) from missing)-count(*) remaining,
      cached || jsonb_object_agg(cache_key,basis) hashes
    from fresh
  ), bases as materialized (
    select t.*,coalesce(cached->>t.cache_key,f.basis) basis
    from ordered t left join fresh f using(cache_key)
  ), groups as materialized (
    select mid,private.course_source_json_hash_v1(jsonb_agg(
      jsonb_build_array(modid,mp,lid,lp,qp,tid,basis,up) order by ordinal)) stamp
    from bases group by mid
  ), supports as materialized (
    select d.mid,private.course_source_json_hash_v1(jsonb_agg(jsonb_build_array(d.dep,g.stamp)
      order by d.dep)) stamp, bool_and(g.stamp is not null) available
    from dependencies d left join groups g on g.mid=d.dep group by d.mid
  ), steps as materialized (
    select b.*,s.available,private.course_source_json_hash_v1(jsonb_build_array(
      'learner-v1','current-inspection-evidence-v1',p_course_id,
      b.kind,b.tid,b.basis,b.modid,b.mp,b.lid,b.lp,b.mid,b.qp,b.up,s.stamp,
      lag(jsonb_build_array(b.tid,b.basis)) over(order by b.ordinal))) path_hash
    from bases b join supports s using(mid)
  ), tickets as materialized (
    select distinct on (path_hash) * from private.course_learner_passes
      where course_id=p_course_id and actor_id=p_actor_id and path_hash in (select path_hash from steps)
      order by path_hash,id desc
  ), current_tickets as (
    select r.* from tickets r left join steps support on support.ordinal=(r.reading->>'posicao')::bigint
      where r.support_hash is not distinct from support.path_hash
  ), inspected as materialized (
    select t.kind,t.tid,t.ordinal,t.basis,t.path_hash,t.focused,r.reading,r.report_hash,
      case when r.report_hash is not null and private.current_course_ai_inspection_v1(e.ai_inspection,t.basis)
        then case when r.report_hash=private.course_source_json_hash_v1(e.ai_inspection->'report')
          and r.inspected_at=(e.ai_inspection->>'inspectedAt')::timestamptz
          then e.ai_inspection#>>'{report,outcome}' end
      end outcome
    from steps t join private.course_entities e on e.course_id=p_course_id and e.entity_id=t.tid
      and e.entity_type=case when t.kind='study_unit' then 'study_unit' else 'microsequence' end
    left join current_tickets r on r.path_hash=t.path_hash
  )
  select case when progress.remaining>0 then jsonb_build_object('pendingBases',progress.remaining)
    else jsonb_build_object('courseId',p_course_id,'courseRevision',c.revision,
    'structureComplete',exists(select 1 from micros where focused)
      and not exists(select 1 from micros q where q.focused and (
        not exists(select 1 from steps s where s.mid=q.mid and s.kind='study_unit' and s.available)
        or (jsonb_typeof(q.content->'explanationPlan')='object' and jsonb_typeof(q.content->'explanation') is distinct from 'object')
        or not exists(select 1 from private.course_authoring_part_didactic_microsequences a
          join private.course_authoring_parts p on p.course_id=a.course_id and p.id=a.authoring_part_id
          where a.course_id=p_course_id and a.didactic_microsequence_id=q.mid and p.materialization_complete)))
      and not exists(select 1 from private.course_authoring_parts p where p.course_id=p_course_id
        and (p_scope_kind='course' or p_scope_kind='authoring_part' and p.id::text=p_scope_id)
        and not p.materialization_complete)
      and not exists(select 1 from private.course_entities branch where branch.course_id=p_course_id
        and branch.entity_type in ('module','lesson') and (p_scope_kind='course' or p_scope_kind=branch.entity_type
          and branch.entity_id=p_scope_id or p_scope_kind='module' and branch.entity_type='lesson' and branch.parent_id=p_scope_id)
        and not exists(select 1 from micros q where case branch.entity_type when 'module' then q.modid else q.lid end=branch.entity_id)),
    'targets',coalesce((select jsonb_agg(jsonb_build_object(
      'targetKind',kind,'targetId',tid,'ordinal',ordinal,'basisHash',basis,'pathHash',path_hash,
      'inScope',focused,'reading',case when report_hash is null or outcome is not null then reading end,
      'reviewed',coalesce(outcome='consistent',false),
      'failed',coalesce(outcome<>'consistent',false)
    ) order by ordinal) from inspected),'[]'::jsonb))
    end, progress.hashes
    into result,updated_hashes from public.courses c cross join progress where c.id=p_course_id;
end $function$;

revoke all on function private.course_learner_pass_snapshot_v1(uuid,uuid,text,text,boolean)
  from public,anon,authenticated,service_role;

create or replace function public.record_course_learner_pass_for_actor_v1(
  p_actor_id uuid,p_course_id uuid,p_expected_revision bigint,p_target_kind text,p_target_id text,
  p_basis_hash text,p_path_hash text,p_reading jsonb,p_report jsonb,p_request_id text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare
  ticket private.course_learner_passes%rowtype;
  snapshot jsonb;
  saved jsonb;
  target jsonb;
  support jsonb;
  basis jsonb;
  normalized_trecho text;
  normalized_interpretacao text;
  normalized_premissa text;
begin
  perform private.require_service_role();
  perform private.require_course_access_v1(p_course_id,p_actor_id,true);
  if (p_reading is null)=(p_report is null) then raise exception 'Etapa inválida.' using errcode='22023'; end if;
  if p_report is not null then
    perform pg_advisory_xact_lock(hashtextextended('course-change-request:'||p_actor_id::text||':'||p_request_id,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course-row:'||p_course_id::text,0));
  perform 1 from public.courses where id=p_course_id for update;
  snapshot:=public.get_course_learner_pass_for_actor_v1(p_actor_id,p_course_id,'course',null);
  select t into target from jsonb_array_elements(snapshot->'targets') t where t->>'pathHash'=p_path_hash
    and t->>'basisHash'=p_basis_hash and t->>'targetId'=p_target_id and t->>'targetKind'=p_target_kind;
  if target is null then raise exception 'Percurso alterado.' using errcode='PT409'; end if;
  if jsonb_typeof(target->'reading')='object' then
    select * into ticket from private.course_learner_passes where course_id=p_course_id
      and actor_id=p_actor_id and path_hash=p_path_hash order by id desc limit 1 for update;
  end if;
  if p_reading is not null and ticket.reading=p_reading then return jsonb_build_object('idempotent',true); end if;
  if (snapshot->>'courseRevision')::bigint is distinct from p_expected_revision then
    raise exception 'O curso mudou.' using errcode='PT409';
  end if;
  if p_reading is not null then
    if ticket.reading is not null then raise exception 'Leitura conflitante.' using errcode='PT409'; end if;
    if jsonb_typeof(p_reading) is distinct from 'object'
      or octet_length(p_reading::text)>8192
      or not p_reading ?& array['trecho','interpretacao','premissa','origem']
      or p_reading-array['trecho','interpretacao','premissa','origem','posicao','apoio']<>'{}'::jsonb
      or jsonb_typeof(p_reading->'trecho') is distinct from 'string'
      or char_length(btrim(p_reading->>'trecho')) not between 1 and 300
      or p_reading->>'trecho' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]'
      or jsonb_typeof(p_reading->'interpretacao') is distinct from 'string'
      or char_length(btrim(p_reading->>'interpretacao')) not between 1 and 600
      or p_reading->>'interpretacao' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]'
      or jsonb_typeof(p_reading->'premissa') is distinct from 'string'
      or char_length(btrim(p_reading->>'premissa')) not between 1 and 600
      or p_reading->>'premissa' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]'
      or jsonb_typeof(p_reading->'origem') is distinct from 'string'
      or p_reading->>'origem' not in('tela','percurso','pre_requisito','sondagem','lacuna')
      or p_reading ? 'apoio' and (jsonb_typeof(p_reading->'apoio') is distinct from 'string'
        or char_length(btrim(p_reading->>'apoio')) not between 1 and 300
        or p_reading->>'apoio' ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]')
      or p_reading ? 'posicao' and (jsonb_typeof(p_reading->'posicao') is distinct from 'number'
        or (p_reading->>'posicao') !~ '^[1-9][0-9]{0,8}$') then
      raise exception 'Leitura de percurso inválida.' using errcode='22023'; end if;
    normalized_trecho:=lower(regexp_replace(btrim(normalize(p_reading->>'trecho')),'\s+',' ','g'));
    normalized_interpretacao:=lower(regexp_replace(btrim(normalize(p_reading->>'interpretacao')),'\s+',' ','g'));
    normalized_premissa:=lower(regexp_replace(btrim(normalize(p_reading->>'premissa')),'\s+',' ','g'));
    if normalized_trecho=normalized_interpretacao or normalized_trecho=normalized_premissa
      or normalized_interpretacao=normalized_premissa then
      raise exception 'Leitura de percurso inválida.' using errcode='22023'; end if;
    if p_target_kind='microsequence_explanation' and p_reading->>'origem' in ('percurso','sondagem') then
      raise exception 'A Explicação não admite premissa de unidade.' using errcode='22023'; end if;
    if p_reading->>'origem' in ('percurso','sondagem') then
      support:=snapshot->'targets'->((p_reading->>'posicao')::integer-1);
      if support->>'targetKind' is distinct from 'study_unit' or (p_reading->>'posicao')::integer<1
        or (case p_reading->>'origem' when 'percurso' then (support->>'ordinal')::integer >= (target->>'ordinal')::integer
          else (support->>'ordinal')::integer <= (target->>'ordinal')::integer end)
      then raise exception 'Apoio fora do percurso.' using errcode='22023'; end if;
    elsif p_reading ? 'posicao' then raise exception 'Posição inesperada.' using errcode='22023'; end if;
    if p_reading->>'origem'='percurso' and not (p_reading ? 'apoio') then
      raise exception 'O percurso exige apoio do ensino anterior.' using errcode='22023'; end if;
    if p_reading->>'origem'='sondagem' and p_reading ? 'apoio' then
      raise exception 'A sondagem não admite apoio.' using errcode='22023'; end if;
    if p_reading->>'origem'='pre_requisito' and not (p_reading ? 'apoio') then
      raise exception 'O pré-requisito exige apoio do público.' using errcode='22023'; end if;
    if p_reading->>'origem'='pre_requisito' and not exists(
      select 1 from private.course_instructional_plans plan where plan.course_id=p_course_id
        and position(lower(regexp_replace(btrim(normalize(p_reading->>'apoio')),'\s+',' ','g')) in
          lower(regexp_replace(btrim(normalize(coalesce(plan.audience,''))),'\s+',' ','g')))>0) then
      raise exception 'O apoio não pertence ao público do curso.' using errcode='22023'; end if;
    insert into private.course_learner_passes(course_id,actor_id,path_hash,reading,support_hash)
      values(p_course_id,p_actor_id,p_path_hash,p_reading,support->>'pathHash');
    update public.courses set revision=revision+1,updated_at=clock_timestamp() where id=p_course_id;
    return jsonb_build_object('idempotent',false);
  end if;
  if ticket.reading is null then raise exception 'Falta a leitura inicial.' using errcode='PT409'; end if;
  if p_report->>'outcome'='consistent' and ticket.reading->>'origem'='lacuna' then
    raise exception 'Uma lacuna identificada exige corrigir a origem antes de concluir.' using errcode='22023'; end if;
  if p_report->>'outcome'='consistent' and ticket.reading->>'origem'='sondagem' then
    basis:=private.course_pedagogical_basis_v1(p_course_id,p_target_kind,p_target_id);
    if p_target_kind<>'study_unit' or not exists(
      select 1 from jsonb_array_elements(coalesce(basis->'studyUnits','[]'::jsonb)) u(value)
      where u.value->>'id'=p_target_id
        and jsonb_typeof(u.value->'content'->'response')='object'
        and exists(select 1 from jsonb_array_elements(coalesce(u.value->'design'->'parameters','[]'::jsonb)) p(parameter)
          where p.parameter->>'parameterId'='practice_position'
            and p.parameter->>'value' in ('before_explanation','before_and_after'))) then
      raise exception 'A sondagem exige prática antes da Explicação e retomada posterior.' using errcode='22023'; end if;
  end if;
  -- Reordering the same six judgments or changing only the summary does
  -- not establish how the material on a different screen was interpreted.
  if p_report->>'outcome'='consistent' and exists(
    select 1 from jsonb_array_elements(snapshot->'targets') other
    join private.course_entities e on e.course_id=p_course_id and e.entity_id=other->>'targetId'
      and e.entity_type=case when other->>'targetKind'='study_unit' then 'study_unit' else 'microsequence' end
    where other->>'pathHash'<>p_path_hash and (other->>'reviewed')::boolean
      and e.ai_inspection#>'{report,checks}' @> (p_report->'checks')
      and e.ai_inspection#>'{report,checks}' <@ (p_report->'checks')
  ) then
    raise exception 'O parecer repete as seis verificações de outro alvo.' using errcode='22023';
  end if;
  saved:=private.record_course_ai_inspection_v1(p_actor_id,p_course_id,p_target_kind,p_target_id,p_basis_hash,p_report,p_request_id);
  if not (saved->>'idempotent')::boolean then
    update private.course_learner_passes set report_hash=private.course_source_json_hash_v1(p_report),
      inspected_at=(saved#>>'{inspection,inspectedAt}')::timestamptz
      where id=ticket.id;
  end if;
  return saved;
end $function$;

revoke all on function public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.record_course_learner_pass_for_actor_v1(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,text)
  to service_role;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261219000100');
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;

commit;
