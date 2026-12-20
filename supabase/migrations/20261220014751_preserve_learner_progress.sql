begin;

-- Um comprovante do estudante não depende de um curso ainda existir.
-- Sem corpo de aula, arquivo, vínculo de acesso ou cópia do curso.
create table private.learner_study_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  state jsonb not null check (private.valid_course_personal_state_v2(state)),
  revision bigint not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  units jsonb not null check (jsonb_array_length(units)>0)
);
create index learner_study_history_by_user on private.learner_study_history(user_id,updated_at desc,id);
revoke all on private.learner_study_history from public,anon,authenticated,service_role;
alter table private.learner_study_history enable row level security;

create or replace function public.list_courses_v1(
  p_query text default null, p_limit integer default 24,
  p_before_updated_at timestamptz default null, p_before_id uuid default null
) returns jsonb language sql stable security definer set search_path=pg_catalog,private,auth as $list$
  select private.list_courses_for_actor_v1(
    auth.uid(),p_query,p_limit,p_before_updated_at,p_before_id
  ) || case when p_query is null and p_before_id is null and p_before_updated_at is null then
    coalesce((
      select jsonb_build_object('studyHistory',jsonb_agg(jsonb_build_object(
        'title',h.title,'updatedAt',h.updated_at,'units',h.units
      ) order by h.updated_at desc,h.id))
      from private.learner_study_history h where h.user_id=auth.uid()
      having count(*)>0
    ),'{}'::jsonb)
  else '{}'::jsonb end
$list$;

drop function public.maintain_course_for_actor_v1(uuid,uuid,text,boolean,text);
create or replace function public.maintain_course_for_actor_v1(p_actor_id uuid,p_course_id uuid,p_operation text,p_confirmed boolean,p_request_id text,p_expected_revision bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,storage as $f$
declare v_course public.courses%rowtype; v_changed boolean:=false; v_now timestamptz:=clock_timestamp(); v_files_changed boolean;
  v_study public.course_personal_states%rowtype;
  v_units jsonb;
  v_readable boolean;
  v_history private.learner_study_history[];
begin
  perform private.require_service_role();
  if p_actor_id is null or p_course_id is null or p_operation is null or p_operation not in('delete_owned_course','leave_shared_course')
    or p_confirmed is distinct from true or p_request_id is null or p_request_id!~'^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' then
    raise exception 'Operação de ciclo de vida de Curso inválida.' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account-delete:'||p_actor_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('course-row:'||p_course_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('course-lifecycle:'||p_course_id::text,0));
  select * into v_course from public.courses where id=p_course_id for update;
  if p_operation='delete_owned_course' then
    if found and v_course.owner_id<>p_actor_id then raise exception 'Somente o proprietário pode excluir este Curso.' using errcode='42501'; end if;
    if found then
      if p_expected_revision is not null and v_course.revision<>p_expected_revision then
        raise exception 'A revisão do curso mudou.' using errcode='PT409';
      end if;
      -- A linha do curso bloqueia novas referências. Fixar também o estado
      -- que vai sair da relação ativa. Validar antes de tocar nos arquivos.
      for v_study in select * from public.course_personal_states
        where course_id=p_course_id and user_id<>p_actor_id order by user_id for update
      loop
        if v_course.visibility<>'public' or v_study.state->'reviewMarks'<>'{}'::jsonb then
          raise exception 'Há dados de outro estudante que exigem preservação.' using errcode='PT409';
        end if;
        select jsonb_agg(jsonb_build_object('lesson',l.content->>'title','title',u.content->>'title',
          'cursor',e.value->>'cursorStudyUnitId'=d.unit_id)
          order by l.position,l.entity_id,d.n),
          bool_and(nullif(btrim(l.content->>'title'),'') is not null and
                   nullif(btrim(u.content->>'title'),'') is not null and
                   ms.entity_id is not null and
                   private.course_entity_readable_v1(p_course_id,v_study.user_id,'study_unit',u.entity_id,u.parent_id))
          into v_units,v_readable
        from jsonb_each(v_study.state#>'{progress,lessons}') e
        cross join lateral jsonb_array_elements_text(e.value->'completedStudyUnitIds') with ordinality d(unit_id,n)
        left join private.course_entities l on l.course_id=p_course_id and l.entity_type='lesson' and l.entity_id=e.key
        left join private.course_entities u on u.course_id=p_course_id and u.entity_type='study_unit' and u.entity_id=d.unit_id
        left join private.course_entities ms on ms.course_id=p_course_id and ms.entity_type='microsequence'
          and ms.entity_id=u.parent_id and ms.parent_id=l.entity_id;
        if v_readable is distinct from true then
          raise exception 'Não foi possível identificar o progresso de outro estudante.' using errcode='PT409';
        end if;
        v_history:=array_append(v_history,row(gen_random_uuid(),v_study.user_id,v_course.title,
          v_study.state,v_study.revision,v_study.created_at,v_study.updated_at,v_units)::private.learner_study_history);
      end loop;
      delete from private.course_source_pdf_upload_intents where course_id=p_course_id;
      delete from private.course_media_upload_intents where course_id=p_course_id;
      update private.course_source_attachments set status='removed',version=version+1,
        updated_at=greatest(v_now,updated_at+interval '1 microsecond'),removed_at=v_now,removed_course_revision=v_course.revision+1
        where course_id=p_course_id and status='active';
      v_files_changed:=found;
      update private.course_media set status='removed',updated_at=v_now where course_id=p_course_id and status='active';
      v_files_changed:=v_files_changed or found;
      if v_files_changed then update public.courses set revision=revision+1,updated_at=v_now where id=p_course_id; end if;
      insert into private.course_source_pdf_delete_intents(actor_id,request_id,course_id,source_id,content_hash,storage_path,state)
        select p_actor_id,'lifecycle:'||md5(o.name),p_course_id,'course-deletion',split_part(split_part(o.name,'/',2),'.',1),o.name,'pending'
        from storage.objects o where o.bucket_id='course-source-pdfs'
          and (split_part(o.name,'/',1)=p_course_id::text or exists(select 1 from private.course_source_attachments a where a.course_id=p_course_id and a.storage_path=o.name))
          and o.name~'^[0-9a-f-]{36}/[a-f0-9]{64}[.]pdf$'
          and not private.course_file_is_referenced_v1(o.bucket_id,o.name) on conflict do nothing;
      insert into private.course_media_delete_intents(course_id,content_hash,media_type,storage_path)
        select p_course_id,split_part(split_part(o.name,'/',2),'.',1),case when right(o.name,4)='.wav' then 'audio/wav' else 'audio/mpeg' end,o.name
        from storage.objects o where o.bucket_id='course-media'
          and (split_part(o.name,'/',1)=p_course_id::text or exists(select 1 from private.course_media m where m.course_id=p_course_id and m.storage_path=o.name))
          and o.name~'^[0-9a-f-]{36}/[a-f0-9]{64}[.](wav|mp3)$'
          and not private.course_file_is_referenced_v1(o.bucket_id,o.name) on conflict do nothing;
      if exists(select 1 from private.course_source_pdf_delete_intents where course_id=p_course_id)
        or exists(select 1 from private.course_media_delete_intents where course_id=p_course_id) then
        return jsonb_build_object('contract','aralearn.course-lifecycle-preparation.v1','courseId',p_course_id,
          'operation',p_operation,'requestId',p_request_id,'status','files_pending',
          'revision',v_course.revision+case when v_files_changed then 1 else 0 end);
      end if;
      insert into private.learner_study_history select * from unnest(v_history);
      delete from public.courses where id=p_course_id and owner_id=p_actor_id; v_changed:=found;
    end if;
  else
    if found and v_course.owner_id=p_actor_id then raise exception 'O proprietário não pode sair do próprio Curso.' using errcode='42501'; end if;
    delete from public.course_access where course_id=p_course_id and user_id=p_actor_id; v_changed:=found;
  end if;
  return jsonb_build_object('contract','aralearn.course-lifecycle.v1','courseId',p_course_id,'operation',p_operation,
    'status',case when v_changed then 'completed' else 'already_absent' end,'changed',v_changed,'requestId',p_request_id);
end $f$;

revoke all on function public.maintain_course_for_actor_v1(uuid,uuid,text,boolean,text,bigint)
  from public,anon,authenticated;
grant execute on function public.maintain_course_for_actor_v1(uuid,uuid,text,boolean,text,bigint) to service_role;

do $manifest$
declare manifest jsonb:=public.get_aralearn_runtime_manifest();
begin
  manifest:=manifest||jsonb_build_object('schemaRevision','20261220014751',
    'features', (select jsonb_agg(value order by value collate "C")
      from jsonb_array_elements_text((manifest->'features') || '["learner-study-history-v1"]'::jsonb) item(value)));
  execute format('create or replace function public.get_aralearn_runtime_manifest() returns jsonb language sql stable security definer set search_path=pg_catalog as %L',
    'select '||quote_literal(manifest::text)||'::jsonb');
end $manifest$;
commit;
