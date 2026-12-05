-- Fase 4: entrevista realizada, retificação versionada, DLP e Termo de CPT

update storage.buckets
   set allowed_mime_types = array['video/*', 'audio/*']
 where id = 'gravacoes';
update storage.buckets
   set allowed_mime_types = array['application/pdf']
 where id = 'documentos';

-- ---------------------------------------------------------------
-- Versões da declaração são imutáveis. A única mudança aceita depois de criada
-- é o bloqueio (bloqueada = true) na assinatura (RN16).
-- ---------------------------------------------------------------
create or replace function public.proteger_declaracao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Declarações não podem ser excluídas' using errcode = '42501';
  end if;
  if old.numero_versao = 1 then
    raise exception 'A declaração original (versão 1) não pode ser alterada' using errcode = '42501';
  end if;
  if old.bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'bloqueada') is distinct from (to_jsonb(old) - 'bloqueada') or not new.bloqueada then
    raise exception 'Uma versão da declaração não pode ser alterada; registre uma nova retificação' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- DLP: só entra na versão mais recente e não bloqueada; depois disso é imutável
create or replace function public.proteger_dlp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_decl record;
begin
  if tg_op <> 'INSERT' then
    raise exception 'DLP registrada não pode ser alterada nem excluída; registre uma nova retificação' using errcode = '42501';
  end if;
  select d.beneficiario_id, d.numero_versao, d.bloqueada into v_decl from public.declaracao d where d.id = new.declaracao_id;
  if v_decl.bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.declaracao
    where beneficiario_id = v_decl.beneficiario_id and numero_versao > v_decl.numero_versao
  ) then
    raise exception 'DLP só pode ser registrada na versão mais recente da declaração' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------
-- Entrevista: iniciar e concluir (RN17: conclusão exige gravação enviada)
-- ---------------------------------------------------------------
create or replace function public.iniciar_entrevista(p_entrevista uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.entrevista
     set inicio = coalesce(inicio, now())
   where id = p_entrevista and not cancelada and fim is null;
  if not found then
    raise exception 'Agendamento não está ativo ou está fora do seu escopo' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.gravacao_existe(p_beneficiario uuid, p_caminho text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.pode_ver_saude(p_beneficiario)
     and p_caminho like p_beneficiario::text || '/%'
     and exists (select 1 from storage.objects o where o.bucket_id = 'gravacoes' and o.name = p_caminho)
$$;

create or replace function public.concluir_entrevista(
  p_entrevista uuid,
  p_gravacao text,
  p_detalhamento text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.entrevista where id = p_entrevista for update;
  if not found then
    raise exception 'Entrevista não encontrada' using errcode = 'P0002';
  end if;
  if v.cancelada or v.fim is not null then
    raise exception 'Esta entrevista já foi encerrada' using errcode = '22023';
  end if;
  if coalesce(p_gravacao, '') = '' or not public.gravacao_existe(v.beneficiario_id, p_gravacao) then
    raise exception 'Anexe a gravação da entrevista antes de concluir' using errcode = '23514';
  end if;
  update public.entrevista
     set inicio = coalesce(inicio, now()),
         fim = now(),
         gravacao_path = p_gravacao,
         detalhamento = coalesce(nullif(trim(p_detalhamento), ''), detalhamento)
   where id = p_entrevista;
  if not found then
    raise exception 'Entrevista fora do seu escopo' using errcode = '42501';
  end if;
  perform public.mudar_status(v.beneficiario_id, 'em_retificacao', null);
end;
$$;

-- ---------------------------------------------------------------
-- Retificação (RN04/RN05): cada gravação cria nova versão com as respostas completas,
-- uma linha de alteração por item mudado (valor anterior, novo, motivo, minuto, autor)
-- e a lista de DLP desta versão.
-- p_alteracoes: {"p1": {"motivo": "...", "minuto": "12:30"}, ...}
-- p_dlps: [{"descricao": "...", "cid10": "I10", "confirmada": true}, ...]
-- ---------------------------------------------------------------
create or replace function public.salvar_retificacao(
  p_beneficiario uuid,
  p_respostas jsonb,
  p_alteracoes jsonb default '{}'::jsonb,
  p_dlps jsonb default '[]'::jsonb,
  p_motivo_dlp text default null,
  p_minuto_dlp text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_ultima record;
  v_original record;
  v_perguntas jsonb;
  v_pergunta jsonb;
  v_id text;
  v_antes text;
  v_depois text;
  v_motivo text;
  v_nova uuid;
  v_mudancas int := 0;
  v_dlp jsonb;
  v_dlps_antes jsonb;
  v_dlps_depois jsonb;
  v_link_cancelado boolean := false;
  v_texto text;
begin
  if not public.pode_ver_saude(p_beneficiario) or not public.tem_perfil('entrevistador', 'gestao') then
    raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
  end if;
  if jsonb_typeof(p_respostas) <> 'object' or jsonb_typeof(p_dlps) <> 'array' then
    raise exception 'Dados da retificação inválidos' using errcode = '22023';
  end if;

  select s.codigo into v_status from public.beneficiario b join public.status s on s.id = b.status_id where b.id = p_beneficiario;
  if v_status = 'agendada' then
    if not exists (
      select 1 from public.entrevista
      where beneficiario_id = p_beneficiario and not cancelada and fim is null and inicio is not null
    ) then
      raise exception 'Inicie a entrevista para retificar durante a chamada' using errcode = '22023';
    end if;
  elsif v_status not in ('em_retificacao', 'aguardando_assinatura') then
    raise exception 'A retificação só é possível durante ou depois da entrevista, até a assinatura' using errcode = '22023';
  end if;

  select * into v_original from public.declaracao where beneficiario_id = p_beneficiario and numero_versao = 1;
  if not found then
    raise exception 'Registre a declaração original antes de retificar' using errcode = '22023';
  end if;
  select * into v_ultima from public.declaracao where beneficiario_id = p_beneficiario order by numero_versao desc limit 1;
  select perguntas into v_perguntas from public.modelo_declaracao where id = v_ultima.modelo_id;

  -- DLP da versão anterior e da nova, normalizadas para comparar
  select coalesce(jsonb_agg(jsonb_build_object('descricao', trim(descricao), 'cid10', cid10, 'confirmada', confirmada) order by trim(descricao), cid10), '[]'::jsonb)
    into v_dlps_antes from public.dlp where declaracao_id = v_ultima.id;
  select coalesce(jsonb_agg(jsonb_build_object(
            'descricao', trim(d ->> 'descricao'),
            'cid10', nullif(upper(replace(trim(d ->> 'cid10'), '.', '')), ''),
            'confirmada', coalesce((d ->> 'confirmada')::boolean, false))
          order by trim(d ->> 'descricao'), nullif(upper(replace(trim(d ->> 'cid10'), '.', '')), '')), '[]'::jsonb)
    into v_dlps_depois from jsonb_array_elements(p_dlps) d where coalesce(trim(d ->> 'descricao'), '') <> '';

  -- Respostas alteradas
  for v_pergunta in select * from jsonb_array_elements(v_perguntas) loop
    v_id := v_pergunta ->> 'id';
    v_antes := nullif(trim(v_ultima.respostas ->> v_id), '');
    v_depois := nullif(trim(p_respostas ->> v_id), '');
    if v_antes is distinct from v_depois then
      v_mudancas := v_mudancas + 1;
    end if;
  end loop;

  if v_mudancas = 0 and v_dlps_antes = v_dlps_depois then
    raise exception 'Nenhuma alteração em relação à versão atual' using errcode = '22023';
  end if;

  -- RN05: alteração depois do envio cancela o link e volta para "Em retificação"
  if v_status = 'aguardando_assinatura' then
    update public.assinatura set status = 'cancelada'
     where beneficiario_id = p_beneficiario and status in ('enviada', 'codigo_confirmado');
    v_link_cancelado := found;
    perform public.mudar_status(p_beneficiario, 'em_retificacao', 'Nova alteração na declaração após o envio para assinatura');
  end if;

  insert into public.declaracao (beneficiario_id, modelo_id, numero_versao, origem, respostas, criado_por)
  values (
    p_beneficiario, v_ultima.modelo_id, v_ultima.numero_versao + 1, 'retificacao',
    (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each_text(p_respostas) e(k, v) where trim(v) <> ''),
    auth.uid()
  )
  returning id into v_nova;

  for v_pergunta in select * from jsonb_array_elements(v_perguntas) loop
    v_id := v_pergunta ->> 'id';
    v_antes := nullif(trim(v_ultima.respostas ->> v_id), '');
    v_depois := nullif(trim(p_respostas ->> v_id), '');
    if v_antes is distinct from v_depois then
      v_motivo := nullif(trim(p_alteracoes -> v_id ->> 'motivo'), '');
      if v_motivo is null then
        raise exception 'Informe o motivo da alteração em: %', v_pergunta ->> 'texto' using errcode = '23514';
      end if;
      insert into public.alteracao_declaracao (declaracao_id, pergunta, valor_anterior, valor_novo, motivo, minuto_gravacao, autor_id)
      values (v_nova, v_id || ' · ' || (v_pergunta ->> 'texto'), v_antes, v_depois, v_motivo,
              nullif(trim(p_alteracoes -> v_id ->> 'minuto'), ''), auth.uid());
    end if;
  end loop;

  for v_dlp in select * from jsonb_array_elements(v_dlps_depois) loop
    insert into public.dlp (declaracao_id, descricao, cid10, confirmada)
    values (v_nova, v_dlp ->> 'descricao', v_dlp ->> 'cid10', (v_dlp ->> 'confirmada')::boolean);
  end loop;

  if v_dlps_antes <> v_dlps_depois then
    v_texto := (
      select string_agg(
        (x ->> 'descricao') || coalesce(' (' || (x ->> 'cid10') || ')', '') || case when (x ->> 'confirmada')::boolean then ' confirmada' else ' a confirmar' end,
        '; ')
      from jsonb_array_elements(v_dlps_depois) x
    );
    insert into public.alteracao_declaracao (declaracao_id, pergunta, valor_anterior, valor_novo, motivo, minuto_gravacao, autor_id)
    values (
      v_nova, 'DLP · Doenças e lesões preexistentes',
      (select string_agg((x ->> 'descricao') || coalesce(' (' || (x ->> 'cid10') || ')', ''), '; ') from jsonb_array_elements(v_dlps_antes) x),
      v_texto,
      coalesce(nullif(trim(p_motivo_dlp), ''), 'DLP identificada na entrevista qualificada'),
      nullif(trim(p_minuto_dlp), ''),
      auth.uid()
    );
  end if;

  return jsonb_build_object(
    'declaracao_id', v_nova,
    'numero_versao', v_ultima.numero_versao + 1,
    'tem_dlp_confirmada', exists (select 1 from public.dlp where declaracao_id = v_nova and confirmada),
    'link_cancelado', v_link_cancelado
  );
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'iniciar_entrevista(uuid)',
    'concluir_entrevista(uuid, text, text)',
    'salvar_retificacao(uuid, jsonb, jsonb, jsonb, text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
revoke execute on function public.gravacao_existe(uuid, text) from public, anon;
grant execute on function public.gravacao_existe(uuid, text) to authenticated;

-- ---------------------------------------------------------------
-- Termo de CPT (RN07): um termo por versão da declaração, sempre a mais recente,
-- gerado a partir do modelo ativo da operadora e com PDF já salvo em documentos/
-- ---------------------------------------------------------------
create unique index termo_cpt_declaracao_unico on public.termo_cpt (declaracao_id);

create or replace function public.documento_existe(p_beneficiario uuid, p_caminho text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.pode_ver_saude(p_beneficiario)
     and p_caminho like p_beneficiario::text || '/%'
     and exists (select 1 from storage.objects o where o.bucket_id = 'documentos' and o.name = p_caminho)
$$;
revoke execute on function public.documento_existe(uuid, text) from public, anon;
grant execute on function public.documento_existe(uuid, text) to authenticated;

create or replace function public.modelo_termo_ativo(p_beneficiario uuid)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id
    from public.beneficiario b
    join public.proposta p on p.id = b.proposta_id
    join public.modelo_termo_cpt m on m.operadora_id = p.operadora_id and m.ativo
   where b.id = p_beneficiario
   order by m.versao desc
   limit 1
$$;

create or replace function public.registrar_termo_cpt(p_declaracao uuid, p_modelo uuid, p_pdf text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_decl record;
  v_id uuid;
begin
  if not public.tem_perfil('entrevistador', 'gestao') then
    raise exception 'Somente entrevistadores e Gestão geram o Termo de CPT' using errcode = '42501';
  end if;
  select * into v_decl from public.declaracao where id = p_declaracao;
  if not found or not public.pode_ver_saude(v_decl.beneficiario_id) then
    raise exception 'Declaração fora do seu escopo' using errcode = '42501';
  end if;
  if v_decl.bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  if exists (select 1 from public.declaracao where beneficiario_id = v_decl.beneficiario_id and numero_versao > v_decl.numero_versao) then
    raise exception 'O termo deve ser gerado sobre a versão mais recente da declaração' using errcode = '22023';
  end if;
  if p_modelo is distinct from public.modelo_termo_ativo(v_decl.beneficiario_id) then
    raise exception 'Use o modelo de termo ativo da operadora' using errcode = '22023';
  end if;
  if not public.documento_existe(v_decl.beneficiario_id, p_pdf) then
    raise exception 'PDF do termo não encontrado' using errcode = '23514';
  end if;
  insert into public.termo_cpt (beneficiario_id, modelo_id, declaracao_id, pdf_path)
  values (v_decl.beneficiario_id, p_modelo, p_declaracao, p_pdf)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Já existe um Termo de CPT para esta versão da declaração' using errcode = '23505';
end;
$$;
revoke execute on function public.registrar_termo_cpt(uuid, uuid, text) from public, anon;
grant execute on function public.registrar_termo_cpt(uuid, uuid, text) to authenticated;
revoke execute on function public.modelo_termo_ativo(uuid) from public, anon;
grant execute on function public.modelo_termo_ativo(uuid) to authenticated;
