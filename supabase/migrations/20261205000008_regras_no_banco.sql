-- Regras de negócio garantidas no banco

-- ---------------------------------------------------------------
-- Escopo de dados de saúde
-- Gestão: todos. Entrevistador: atribuídos a ele, à equipe dele, ou ainda sem entrevistador.
-- ---------------------------------------------------------------
create or replace function public.pode_ver_saude(p_beneficiario uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case public.perfil_atual()
    when 'gestao' then exists (select 1 from public.beneficiario b where b.id = p_beneficiario)
    when 'entrevistador' then exists (
      select 1
      from public.beneficiario b
      left join public.usuario e on e.id = b.entrevistador_id
      where b.id = p_beneficiario
        and (
          b.entrevistador_id is null
          or b.entrevistador_id = auth.uid()
          or (e.equipe is not null and e.equipe = public.equipe_atual())
        )
    )
    else false
  end
$$;

create or replace function public.pode_ver_saude_declaracao(p_declaracao uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select public.pode_ver_saude(d.beneficiario_id) from public.declaracao d where d.id = p_declaracao),
    false
  )
$$;

-- ---------------------------------------------------------------
-- RN03 / RN16: declaração original imutável; declaração bloqueada imutável; nunca excluir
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
  -- campos de identidade da versão nunca mudam
  if new.beneficiario_id <> old.beneficiario_id or new.numero_versao <> old.numero_versao
     or new.origem <> old.origem or new.modelo_id <> old.modelo_id then
    raise exception 'Não é permitido mudar a identificação da versão da declaração' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger declaracao_proteger
  before update or delete on public.declaracao
  for each row execute function public.proteger_declaracao();

-- Versões são sequenciais por beneficiário e retificação só depois da original
create or replace function public.validar_nova_declaracao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ultima int;
begin
  select max(numero_versao) into v_ultima from public.declaracao where beneficiario_id = new.beneficiario_id;
  if coalesce(v_ultima, 0) + 1 <> new.numero_versao then
    raise exception 'Versão da declaração fora de sequência (esperada %)', coalesce(v_ultima, 0) + 1
      using errcode = '23514';
  end if;
  if new.bloqueada then
    raise exception 'Uma nova versão não pode nascer bloqueada' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger declaracao_validar_nova
  before insert on public.declaracao
  for each row execute function public.validar_nova_declaracao();

-- RN04: alteração é registro histórico: só INSERT, e não em versão original/bloqueada
create or replace function public.proteger_alteracao_declaracao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_versao int;
  v_bloqueada boolean;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Alterações registradas não podem ser modificadas nem excluídas' using errcode = '42501';
  end if;
  select numero_versao, bloqueada into v_versao, v_bloqueada from public.declaracao where id = new.declaracao_id;
  if v_versao = 1 then
    raise exception 'Alterações pertencem a uma versão de retificação, não à original' using errcode = '23514';
  end if;
  if v_bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger alteracao_declaracao_proteger
  before insert or update or delete on public.alteracao_declaracao
  for each row execute function public.proteger_alteracao_declaracao();

-- DLP: não muda em declaração bloqueada; DLP da versão original é imutável
create or replace function public.proteger_dlp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_declaracao uuid := case when tg_op = 'DELETE' then old.declaracao_id else new.declaracao_id end;
  v_versao int;
  v_bloqueada boolean;
begin
  if tg_op = 'UPDATE' and new.declaracao_id <> old.declaracao_id then
    raise exception 'Não é permitido mover a DLP de declaração' using errcode = '42501';
  end if;
  select numero_versao, bloqueada into v_versao, v_bloqueada from public.declaracao where id = v_declaracao;
  if v_bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  if tg_op <> 'INSERT' and v_versao = 1 then
    raise exception 'A DLP da declaração original não pode ser alterada' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger dlp_proteger
  before insert or update or delete on public.dlp
  for each row execute function public.proteger_dlp();

-- ---------------------------------------------------------------
-- RN07: só existe termo com DLP confirmada na declaração do mesmo beneficiário
-- RN16: termo bloqueado não muda; nunca excluir
-- ---------------------------------------------------------------
create or replace function public.proteger_termo_cpt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Termos de CPT não podem ser excluídos' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.bloqueado then
    raise exception 'Termo de CPT bloqueado após a assinatura' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.declaracao d
    where d.id = new.declaracao_id and d.beneficiario_id = new.beneficiario_id
  ) then
    raise exception 'A declaração do termo não pertence ao beneficiário' using errcode = '23514';
  end if;
  if not exists (select 1 from public.dlp where declaracao_id = new.declaracao_id and confirmada) then
    raise exception 'O Termo de CPT exige ao menos uma DLP confirmada' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger termo_cpt_proteger
  before insert or update or delete on public.termo_cpt
  for each row execute function public.proteger_termo_cpt();

-- RN16: evidências da assinatura imutáveis depois de assinada; nunca excluir
create or replace function public.proteger_assinatura()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Registros de assinatura não podem ser excluídos' using errcode = '42501';
  end if;
  if old.status = 'assinada' then
    raise exception 'Assinatura concluída: evidências bloqueadas' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger assinatura_proteger
  before update or delete on public.assinatura
  for each row execute function public.proteger_assinatura();

-- Registros históricos: só INSERT
create or replace function public.somente_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Registro histórico: não pode ser alterado nem excluído (%)', tg_table_name using errcode = '42501';
end;
$$;

create trigger historico_status_somente_insert
  before update or delete on public.historico_status
  for each row execute function public.somente_insert();
create trigger tentativa_contato_somente_insert
  before update or delete on public.tentativa_contato
  for each row execute function public.somente_insert();
create trigger dispensa_somente_insert
  before update or delete on public.dispensa
  for each row execute function public.somente_insert();

-- ---------------------------------------------------------------
-- Status: transições validadas e histórico (RN15)
-- ---------------------------------------------------------------
create or replace function public.status_por_codigo(p_codigo text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.status where codigo = p_codigo
$$;

-- Novo beneficiário sempre entra em "Aguardando contato" (RN01) e gera histórico
create or replace function public.beneficiario_status_inicial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.status_id := public.status_por_codigo('aguardando_contato');
    if new.status_id is null then
      raise exception 'Status inicial "aguardando_contato" não configurado';
    end if;
    new.status_desde := now();
    return new;
  end if;
  -- UPDATE: status só muda pela função mudar_status
  if new.status_id is distinct from old.status_id
     and coalesce(current_setting('app.mudando_status', true), '') <> 'on' then
    raise exception 'Use a função mudar_status para alterar o status' using errcode = '42501';
  end if;
  if new.status_desde is distinct from old.status_desde
     and coalesce(current_setting('app.mudando_status', true), '') <> 'on' then
    new.status_desde := old.status_desde;
  end if;
  return new;
end;
$$;

create trigger beneficiario_status
  before insert or update on public.beneficiario
  for each row execute function public.beneficiario_status_inicial();

create or replace function public.beneficiario_historico_inicial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.historico_status (beneficiario_id, status_anterior_id, status_novo_id, autor_id)
  values (new.id, null, new.status_id, auth.uid());
  return null;
end;
$$;

create trigger beneficiario_historico_inicial
  after insert on public.beneficiario
  for each row execute function public.beneficiario_historico_inicial();

create or replace function public.mudar_status(
  p_beneficiario uuid,
  p_destino text,
  p_justificativa text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfil public.perfil := public.perfil_atual();
  v_sistema boolean := coalesce(auth.role(), '') = 'service_role';
  v_atual uuid;
  v_final boolean;
  v_destino uuid;
begin
  if not v_sistema then
    if v_perfil is null or v_perfil not in ('entrevistador', 'gestao') then
      raise exception 'Sem permissão para mudar status' using errcode = '42501';
    end if;
    if not public.pode_ver_saude(p_beneficiario) then
      raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
    end if;
  end if;

  select b.status_id, s.final into v_atual, v_final
  from public.beneficiario b
  join public.status s on s.id = b.status_id
  where b.id = p_beneficiario
  for update of b;
  if not found then
    raise exception 'Beneficiário não encontrado' using errcode = 'P0002';
  end if;

  v_destino := public.status_por_codigo(p_destino);
  if v_destino is null then
    raise exception 'Status de destino inexistente: %', p_destino using errcode = '22023';
  end if;
  if v_destino = v_atual then
    raise exception 'O beneficiário já está neste status' using errcode = '22023';
  end if;

  if v_final then
    -- Reabertura de status final: só Gestão, com justificativa
    if v_sistema or v_perfil <> 'gestao' then
      raise exception 'Somente a Gestão pode reabrir um status final' using errcode = '42501';
    end if;
    if coalesce(trim(p_justificativa), '') = '' then
      raise exception 'Justificativa obrigatória para reabrir um status final' using errcode = '22023';
    end if;
  elsif not exists (
    select 1 from public.transicao_status
    where status_origem_id = v_atual and status_destino_id = v_destino
  ) then
    raise exception 'Transição de status não permitida' using errcode = '22023';
  end if;

  perform set_config('app.mudando_status', 'on', true);
  update public.beneficiario
     set status_id = v_destino, status_desde = now()
   where id = p_beneficiario;
  perform set_config('app.mudando_status', 'off', true);

  insert into public.historico_status (beneficiario_id, status_anterior_id, status_novo_id, autor_id, justificativa)
  values (p_beneficiario, v_atual, v_destino, auth.uid(), nullif(trim(p_justificativa), ''));
end;
$$;

revoke execute on function public.mudar_status(uuid, text, text) from public, anon;
grant execute on function public.mudar_status(uuid, text, text) to authenticated, service_role;
