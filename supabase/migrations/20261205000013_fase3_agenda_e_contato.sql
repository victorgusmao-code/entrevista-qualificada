-- Fase 3: agenda, tentativas de contato e dispensa.
-- As funções rodam com os direitos de quem chama (RLS vale) e mudam o status pela mudar_status,
-- tudo numa transação: se a mudança de status for recusada, nada é gravado.

alter table public.entrevista
  add column cancelada_em timestamptz,
  add column cancelada_por uuid references public.usuario (id),
  add column motivo_cancelamento text check (motivo_cancelamento in ('faltou', 'pediu_nova_data', 'cancelada_equipe')),
  add column criado_por uuid references public.usuario (id),
  add constraint entrevista_cancelamento_ck check (not cancelada or (cancelada_em is not null and motivo_cancelamento is not null)),
  add constraint entrevista_link_ck check (link_reuniao is null or link_reuniao ~ '^https://');
create index entrevista_cancelada_por_idx on public.entrevista (cancelada_por);
create index entrevista_criado_por_idx on public.entrevista (criado_por);
create index entrevista_data_idx on public.entrevista (data_agendada) where not cancelada;

-- Só uma entrevista ativa (agendada, não realizada, não cancelada) por beneficiário
create unique index entrevista_uma_ativa_idx on public.entrevista (beneficiario_id) where not cancelada and fim is null;

insert into public.parametro (chave, valor, descricao) values
  ('duracao_entrevista_minutos', '30', 'Duração prevista da entrevista, usada para apontar conflito de agenda')
on conflict (chave) do nothing;

-- Entrevista cancelada ou realizada não volta a ser editada no agendamento
create or replace function public.proteger_entrevista()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Entrevistas não podem ser excluídas; cancele o agendamento' using errcode = '42501';
  end if;
  if old.cancelada then
    raise exception 'Agendamento cancelado não pode ser alterado' using errcode = '42501';
  end if;
  if new.beneficiario_id <> old.beneficiario_id then
    raise exception 'Não é permitido mover a entrevista para outro beneficiário' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger entrevista_proteger
  before update or delete on public.entrevista
  for each row execute function public.proteger_entrevista();

-- ---------------------------------------------------------------
create or replace function public.conflito_agenda(p_entrevistador uuid, p_data timestamptz, p_ignorar uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.entrevista e
    where e.entrevistador_id = p_entrevistador
      and not e.cancelada and e.fim is null
      and (p_ignorar is null or e.id <> p_ignorar)
      and abs(extract(epoch from (e.data_agendada - p_data))) <
          coalesce((select (valor #>> '{}')::numeric from public.parametro where chave = 'duracao_entrevista_minutos'), 30) * 60
  )
$$;

create or replace function public.validar_agendamento(p_canal public.canal_entrevista, p_data timestamptz, p_link text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_data is null or p_data < now() - interval '5 minutes' then
    raise exception 'A data do agendamento precisa ser futura' using errcode = '22023';
  end if;
  if p_canal = 'video' and coalesce(trim(p_link), '') = '' then
    raise exception 'Informe o link da reunião para entrevista por vídeo' using errcode = '22023';
  end if;
  if p_link is not null and trim(p_link) <> '' and trim(p_link) !~ '^https://' then
    raise exception 'O link da reunião deve começar com https://' using errcode = '22023';
  end if;
end;
$$;

-- Agendar: cria a entrevista, atribui o entrevistador se ninguém tiver e muda para "Agendada"
create or replace function public.agendar_entrevista(
  p_beneficiario uuid,
  p_canal public.canal_entrevista,
  p_data timestamptz,
  p_link text default null,
  p_entrevistador uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entrevistador uuid := coalesce(p_entrevistador, auth.uid());
  v_atual uuid;
  v_id uuid;
begin
  if not public.tem_perfil('entrevistador', 'gestao') then
    raise exception 'Sem permissão para agendar' using errcode = '42501';
  end if;
  if v_entrevistador <> auth.uid() and not public.tem_perfil('gestao') then
    raise exception 'Somente a Gestão agenda para outro entrevistador' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.usuario where id = v_entrevistador and perfil in ('entrevistador', 'gestao') and ativo
  ) then
    raise exception 'Entrevistador inválido' using errcode = '22023';
  end if;
  perform public.validar_agendamento(p_canal, p_data, p_link);
  if exists (
    select 1 from public.entrevista where beneficiario_id = p_beneficiario and not cancelada and fim is null
  ) then
    raise exception 'Já existe um agendamento ativo. Remarque ou cancele o atual.' using errcode = '23505';
  end if;
  if public.conflito_agenda(v_entrevistador, p_data) then
    raise exception 'Conflito de agenda: o entrevistador já tem entrevista nesse horário' using errcode = '23P01';
  end if;

  select entrevistador_id into v_atual from public.beneficiario where id = p_beneficiario;
  if not found or not public.pode_ver_saude(p_beneficiario) then
    raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
  end if;
  if v_atual is null then
    update public.beneficiario set entrevistador_id = v_entrevistador where id = p_beneficiario;
  end if;

  insert into public.entrevista (beneficiario_id, entrevistador_id, canal, data_agendada, link_reuniao, criado_por)
  values (p_beneficiario, v_entrevistador, p_canal, p_data, nullif(trim(p_link), ''), auth.uid())
  returning id into v_id;

  perform public.mudar_status(p_beneficiario, 'agendada', null);
  return v_id;
end;
$$;

-- Remarcar (mover na agenda) mantém o status "Agendada"
create or replace function public.remarcar_entrevista(
  p_entrevista uuid,
  p_data timestamptz,
  p_link text default null,
  p_canal public.canal_entrevista default null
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
    raise exception 'Agendamento não encontrado' using errcode = 'P0002';
  end if;
  if v.cancelada or v.fim is not null or v.inicio is not null then
    raise exception 'Só é possível remarcar entrevista ainda não iniciada' using errcode = '22023';
  end if;
  perform public.validar_agendamento(coalesce(p_canal, v.canal), p_data, coalesce(nullif(trim(p_link), ''), v.link_reuniao));
  if public.conflito_agenda(v.entrevistador_id, p_data, p_entrevista) then
    raise exception 'Conflito de agenda: o entrevistador já tem entrevista nesse horário' using errcode = '23P01';
  end if;
  update public.entrevista
     set data_agendada = p_data,
         link_reuniao = coalesce(nullif(trim(p_link), ''), link_reuniao),
         canal = coalesce(p_canal, canal)
   where id = p_entrevista;
  if not found then
    raise exception 'Agendamento fora do seu escopo' using errcode = '42501';
  end if;
end;
$$;

-- Cancelar / ausência: cancela o agendamento e muda para "Reagendada ou ausente"
create or replace function public.cancelar_entrevista(
  p_entrevista uuid,
  p_motivo text,
  p_observacao text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v record;
  v_texto text;
begin
  if p_motivo not in ('faltou', 'pediu_nova_data', 'cancelada_equipe') then
    raise exception 'Motivo de cancelamento inválido' using errcode = '22023';
  end if;
  select * into v from public.entrevista where id = p_entrevista for update;
  if not found then
    raise exception 'Agendamento não encontrado' using errcode = 'P0002';
  end if;
  if v.cancelada or v.fim is not null then
    raise exception 'Este agendamento já foi encerrado' using errcode = '22023';
  end if;
  update public.entrevista
     set cancelada = true, cancelada_em = now(), cancelada_por = auth.uid(), motivo_cancelamento = p_motivo
   where id = p_entrevista;
  if not found then
    raise exception 'Agendamento fora do seu escopo' using errcode = '42501';
  end if;
  v_texto := case p_motivo
    when 'faltou' then 'Beneficiário faltou à entrevista'
    when 'pediu_nova_data' then 'Beneficiário pediu nova data'
    else 'Agendamento cancelado pela equipe'
  end || coalesce(': ' || nullif(trim(p_observacao), ''), '');
  perform public.mudar_status(v.beneficiario_id, 'reagendada_ausente', v_texto);
end;
$$;

-- Tentativa de contato. Sem sucesso: move para "Sem contato" quando a transição existir.
create or replace function public.registrar_tentativa(
  p_beneficiario uuid,
  p_canal text,
  p_resultado text,
  p_motivo text default null
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  insert into public.tentativa_contato (beneficiario_id, canal, resultado, motivo, autor_id)
  values (p_beneficiario, p_canal, p_resultado, nullif(trim(p_motivo), ''), auth.uid());

  select s.codigo into v_status
  from public.beneficiario b join public.status s on s.id = b.status_id where b.id = p_beneficiario;

  if p_resultado <> 'sucesso' and v_status <> 'sem_contato' and exists (
    select 1 from public.transicao_status t
    join public.status o on o.id = t.status_origem_id
    join public.status d on d.id = t.status_destino_id
    where o.codigo = v_status and d.codigo = 'sem_contato'
  ) then
    perform public.mudar_status(p_beneficiario, 'sem_contato', null);
    v_status := 'sem_contato';
  end if;
  return v_status;
end;
$$;

-- Dispensa (RN08): motivo da lista ativa, observação opcional; muda para "Dispensada"
create or replace function public.registrar_dispensa(
  p_beneficiario uuid,
  p_motivo uuid,
  p_observacao text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.motivo_dispensa where id = p_motivo and ativo) then
    raise exception 'Escolha um motivo de dispensa da lista' using errcode = '22023';
  end if;
  insert into public.dispensa (beneficiario_id, motivo_id, observacao, autor_id)
  values (p_beneficiario, p_motivo, nullif(trim(p_observacao), ''), auth.uid());
  perform public.mudar_status(p_beneficiario, 'dispensada', null);
end;
$$;

-- Contato para convite: o do próprio beneficiário ou, se faltar (ex.: dependente menor), o do titular.
-- Só dados de contato, nada de saúde.
create or replace function public.contato_convite(p_beneficiario uuid)
returns table (nome text, email text, telefone text, do_titular boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.nome,
         coalesce(b.email, t.email),
         coalesce(b.telefone, t.telefone),
         (b.email is null or b.telefone is null) and b.tipo = 'dependente'
  from public.beneficiario b
  left join public.beneficiario t on t.proposta_id = b.proposta_id and t.tipo = 'titular'
  where b.id = p_beneficiario
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'agendar_entrevista(uuid, public.canal_entrevista, timestamptz, text, uuid)',
    'remarcar_entrevista(uuid, timestamptz, text, public.canal_entrevista)',
    'cancelar_entrevista(uuid, text, text)',
    'registrar_tentativa(uuid, text, text, text)',
    'registrar_dispensa(uuid, uuid, text)',
    'contato_convite(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

revoke execute on function public.conflito_agenda(uuid, timestamptz, uuid) from public, anon;
grant execute on function public.conflito_agenda(uuid, timestamptz, uuid) to authenticated;
