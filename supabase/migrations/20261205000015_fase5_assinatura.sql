-- Fase 5: envio para assinatura, página pública com código, evidências e bloqueio (RN11, RN12, RN13, RN16)

alter table public.assinatura
  add column telefone_codigo text,
  add column codigo_hash text,
  add column codigo_enviado_em timestamptz,
  add column codigo_expira_em timestamptz,
  add column codigos_enviados int not null default 0,
  add column codigo_tentativas int not null default 0,
  add column codigo_confirmado_em timestamptz,
  add column documentos_hash jsonb,
  add column cancelada_em timestamptz;

-- Um envio ativo por beneficiário
create unique index assinatura_ativa_unica on public.assinatura (beneficiario_id)
  where status in ('enviada', 'codigo_confirmado');

insert into public.parametro (chave, valor, descricao) values
  ('minutos_validade_codigo_assinatura', '10', 'Validade do código de confirmação da assinatura, em minutos'),
  ('tentativas_codigo_assinatura', '5', 'Tentativas erradas do código antes de exigir um novo'),
  ('envios_codigo_assinatura', '5', 'Máximo de códigos enviados por link de assinatura')
on conflict (chave) do nothing;

-- Bloqueio na assinatura vale para todas as versões, inclusive a original sem retificação
create or replace function public.proteger_declaracao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Declarações não podem ser excluídas' using errcode = '42501';
  end if;
  if old.bloqueada then
    raise exception 'Declaração bloqueada após a assinatura' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'bloqueada') is distinct from (to_jsonb(old) - 'bloqueada') or not new.bloqueada then
    if old.numero_versao = 1 then
      raise exception 'A declaração original (versão 1) não pode ser alterada' using errcode = '42501';
    end if;
    raise exception 'Uma versão da declaração não pode ser alterada; registre uma nova retificação' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Bloqueio só pela conclusão da assinatura (service_role)
create or replace function public.proteger_bloqueio_assinatura()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_setting('app.assinando', true) is distinct from 'on' then
    raise exception 'O bloqueio acontece só na assinatura do beneficiário' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger declaracao_bloqueio
  before update of bloqueada on public.declaracao
  for each row when (new.bloqueada and not old.bloqueada)
  execute function public.proteger_bloqueio_assinatura();
create trigger termo_cpt_bloqueio
  before update of bloqueado on public.termo_cpt
  for each row when (new.bloqueado and not old.bloqueado)
  execute function public.proteger_bloqueio_assinatura();

-- Assinatura: equipe interna só cria envio (pela função) e cancela; o resto é do servidor público
create or replace function public.proteger_assinatura()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Registros de assinatura não podem ser excluídos' using errcode = '42501';
  end if;
  if old.status in ('assinada', 'cancelada', 'expirada') then
    raise exception 'Assinatura encerrada: evidências bloqueadas' using errcode = '42501';
  end if;
  if coalesce(auth.role(), '') <> 'service_role' then
    -- usuário interno: só pode cancelar
    if new.status <> 'cancelada'
       or (to_jsonb(new) - 'status' - 'cancelada_em') is distinct from (to_jsonb(old) - 'status' - 'cancelada_em') then
      raise exception 'Somente o cancelamento do envio é permitido' using errcode = '42501';
    end if;
    new.cancelada_em := now();
  end if;
  return new;
end;
$$;

create or replace function public.cancelar_assinatura_ao_cancelar()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'cancelada' and new.cancelada_em is null then
    new.cancelada_em := now();
  end if;
  return new;
end;
$$;
create trigger assinatura_cancelada_em
  before update on public.assinatura
  for each row execute function public.cancelar_assinatura_ao_cancelar();

-- ---------------------------------------------------------------
-- Envio (Entrevistador/Gestão). O servidor gera os PDFs e o token; aqui ficam as regras.
-- p_documentos: [{"nome": "...", "caminho": "<benef>/..."}]
-- ---------------------------------------------------------------
create or replace function public.enviar_para_assinatura(
  p_beneficiario uuid,
  p_declaracao uuid,
  p_email text,
  p_observacao_troca text,
  p_token_hash text,
  p_documentos jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_decl record;
  v_termo uuid;
  v_email_proposta text;
  v_troca boolean;
  v_horas numeric;
  v_expira timestamptz;
  v_id uuid;
  v_doc jsonb;
begin
  if not public.tem_perfil('entrevistador', 'gestao') or not public.pode_ver_saude(p_beneficiario) then
    raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
  end if;
  select s.codigo into v_status from public.beneficiario b join public.status s on s.id = b.status_id where b.id = p_beneficiario;
  if v_status not in ('em_retificacao', 'aguardando_assinatura') then
    raise exception 'O envio para assinatura é feito depois da entrevista, em "Em retificação"' using errcode = '22023';
  end if;

  select * into v_decl from public.declaracao where id = p_declaracao and beneficiario_id = p_beneficiario;
  if not found then
    raise exception 'Declaração não encontrada' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.declaracao where beneficiario_id = p_beneficiario and numero_versao > v_decl.numero_versao) then
    raise exception 'Envie a versão mais recente da declaração' using errcode = '22023';
  end if;
  if v_decl.bloqueada then
    raise exception 'Declaração já assinada' using errcode = '22023';
  end if;
  if v_decl.respostas = '{}'::jsonb then
    raise exception 'Registre as respostas da declaração na retificação antes de enviar' using errcode = '22023';
  end if;
  if exists (select 1 from public.dlp where declaracao_id = v_decl.id and not confirmada) then
    raise exception 'Há DLP a confirmar: escolha o CID-10 ou remova antes de enviar' using errcode = '22023';
  end if;
  if exists (select 1 from public.dlp where declaracao_id = v_decl.id and confirmada) then
    select id into v_termo from public.termo_cpt where declaracao_id = v_decl.id;
    if v_termo is null then
      raise exception 'Gere o Termo de CPT antes de enviar' using errcode = '22023';
    end if;
  end if;

  p_email := lower(trim(p_email));
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail de assinatura inválido' using errcode = '22023';
  end if;
  select lower(c.email) into v_email_proposta from public.contato_convite(p_beneficiario) c;
  v_troca := p_email is distinct from v_email_proposta;
  if v_troca and coalesce(trim(p_observacao_troca), '') = '' then
    raise exception 'Informe a observação sobre a formalização do titular para trocar o e-mail' using errcode = '23514';
  end if;

  if jsonb_typeof(p_documentos) <> 'array' or jsonb_array_length(p_documentos) = 0 then
    raise exception 'Documentos do envio ausentes' using errcode = '22023';
  end if;
  for v_doc in select * from jsonb_array_elements(p_documentos) loop
    if not public.documento_existe(p_beneficiario, v_doc ->> 'caminho') then
      raise exception 'Documento do envio não encontrado' using errcode = '23514';
    end if;
  end loop;

  -- Um envio novo cancela o anterior
  update public.assinatura set status = 'cancelada'
   where beneficiario_id = p_beneficiario and status in ('enviada', 'codigo_confirmado');

  select coalesce((select (valor #>> '{}')::numeric from public.parametro where chave = 'validade_link_assinatura_horas'), 72) into v_horas;
  v_expira := now() + make_interval(secs => v_horas * 3600);

  insert into public.assinatura (
    beneficiario_id, declaracao_id, termo_cpt_id, documentos, email_usado, troca_email,
    observacao_troca, trocado_por, token_hash, expira_em, enviado_por
  ) values (
    p_beneficiario, v_decl.id, v_termo, p_documentos, p_email, v_troca,
    case when v_troca then trim(p_observacao_troca) end, case when v_troca then auth.uid() end,
    p_token_hash, v_expira, auth.uid()
  ) returning id into v_id;

  if v_status = 'em_retificacao' then
    perform public.mudar_status(p_beneficiario, 'aguardando_assinatura', null);
  end if;
  return jsonb_build_object('id', v_id, 'expira_em', v_expira, 'troca_email', v_troca);
end;
$$;
revoke execute on function public.enviar_para_assinatura(uuid, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.enviar_para_assinatura(uuid, uuid, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- Funções da página pública: só o servidor (service_role) chama, depois de validar o token.
-- ---------------------------------------------------------------
create or replace function public.assinatura_abrir(p_token_hash text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v record;
begin
  select a.*, b.nome into v
    from public.assinatura a join public.beneficiario b on b.id = a.beneficiario_id
   where a.token_hash = p_token_hash;
  if not found then
    return jsonb_build_object('valida', false);
  end if;
  if v.status in ('enviada', 'codigo_confirmado') and v.expira_em <= now() then
    update public.assinatura set status = 'expirada' where id = v.id;
    return jsonb_build_object('valida', false);
  end if;
  if v.status not in ('enviada', 'codigo_confirmado') then
    return jsonb_build_object('valida', false, 'assinada', v.status = 'assinada', 'id', case when v.status = 'assinada' then v.id end);
  end if;
  return jsonb_build_object(
    'valida', true,
    'id', v.id,
    'beneficiario_id', v.beneficiario_id,
    'declaracao_id', v.declaracao_id,
    'termo_cpt_id', v.termo_cpt_id,
    'nome', v.nome,
    'documentos', v.documentos,
    'codigo_confirmado', v.status = 'codigo_confirmado',
    'codigo_enviado', v.codigo_hash is not null and v.codigo_expira_em > now(),
    'expira_em', v.expira_em
  );
end;
$$;

-- Registra o código (hash) e devolve o celular para o envio
create or replace function public.assinatura_gerar_codigo(p_id uuid, p_codigo_hash text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v record;
  v_tel text;
  v_minutos numeric;
  v_max int;
begin
  select * into v from public.assinatura where id = p_id for update;
  if not found or v.status <> 'enviada' or v.expira_em <= now() then
    raise exception 'Link indisponível' using errcode = '22023';
  end if;
  select coalesce((select (valor #>> '{}')::int from public.parametro where chave = 'envios_codigo_assinatura'), 5) into v_max;
  if v.codigos_enviados >= v_max then
    raise exception 'Limite de códigos atingido. Fale com a equipe que enviou o link.' using errcode = '22023';
  end if;
  if v.codigo_enviado_em > now() - interval '60 seconds' then
    raise exception 'Aguarde um minuto para pedir outro código' using errcode = '22023';
  end if;
  select coalesce(b.telefone, t.telefone) into v_tel
    from public.beneficiario b
    left join public.beneficiario t on t.proposta_id = b.proposta_id and t.tipo = 'titular'
   where b.id = v.beneficiario_id;
  if v_tel is null then
    raise exception 'Sem celular cadastrado para o código. Fale com a equipe que enviou o link.' using errcode = '22023';
  end if;
  select coalesce((select (valor #>> '{}')::numeric from public.parametro where chave = 'minutos_validade_codigo_assinatura'), 10) into v_minutos;
  update public.assinatura
     set codigo_hash = p_codigo_hash,
         codigo_enviado_em = now(),
         codigo_expira_em = now() + make_interval(secs => v_minutos * 60),
         codigos_enviados = codigos_enviados + 1,
         codigo_tentativas = 0,
         telefone_codigo = v_tel
   where id = p_id;
  return v_tel;
end;
$$;

create or replace function public.assinatura_confirmar_codigo(p_id uuid, p_codigo_hash text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v record;
  v_max int;
begin
  select * into v from public.assinatura where id = p_id for update;
  if not found or v.status <> 'enviada' or v.expira_em <= now() then
    return 'indisponivel';
  end if;
  select coalesce((select (valor #>> '{}')::int from public.parametro where chave = 'tentativas_codigo_assinatura'), 5) into v_max;
  if v.codigo_hash is null or v.codigo_expira_em <= now() or v.codigo_tentativas >= v_max then
    return 'expirado';
  end if;
  if v.codigo_hash <> p_codigo_hash then
    update public.assinatura set codigo_tentativas = codigo_tentativas + 1 where id = p_id;
    return case when v.codigo_tentativas + 1 >= v_max then 'expirado' else 'incorreto' end;
  end if;
  update public.assinatura
     set status = 'codigo_confirmado', codigo_confirmado = true, codigo_confirmado_em = now()
   where id = p_id;
  return 'ok';
end;
$$;

-- Conclusão: grava evidências, bloqueia documentos (RN16), alerta o entrevistador (RN13) e conclui o status
create or replace function public.assinatura_concluir(
  p_id uuid,
  p_data_hora timestamptz,
  p_ip inet,
  p_dispositivo text,
  p_geolocalizacao jsonb,
  p_documentos_hash jsonb,
  p_pdf_assinado text,
  p_hash text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v record;
  v_entrevistador uuid;
  v_destino text;
begin
  select * into v from public.assinatura where id = p_id for update;
  if not found or v.status <> 'codigo_confirmado' or v.expira_em <= now() then
    raise exception 'Link indisponível' using errcode = '22023';
  end if;
  if p_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Hash inválido' using errcode = '22023';
  end if;
  update public.assinatura
     set status = 'assinada', data_hora = p_data_hora, ip = p_ip, dispositivo = left(p_dispositivo, 500),
         geolocalizacao = p_geolocalizacao, documentos_hash = p_documentos_hash,
         pdf_assinado_path = p_pdf_assinado, hash = p_hash
   where id = p_id;
  update public.declaracao set bloqueada = true where id = v.declaracao_id;
  if v.termo_cpt_id is not null then
    update public.termo_cpt set bloqueado = true where id = v.termo_cpt_id;
  end if;

  v_destino := case when v.termo_cpt_id is null then 'concluida_sem_cpt' else 'concluida_com_cpt' end;
  perform public.mudar_status(v.beneficiario_id, v_destino, 'Assinatura eletrônica do beneficiário');

  select coalesce(
           b.entrevistador_id,
           (select e.entrevistador_id from public.entrevista e where e.beneficiario_id = b.id and e.fim is not null order by e.fim desc limit 1)
         ) into v_entrevistador
    from public.beneficiario b where b.id = v.beneficiario_id;
  if v_entrevistador is not null then
    insert into public.notificacao (usuario_id, tipo, beneficiario_id) values (v_entrevistador, 'assinatura_concluida', v.beneficiario_id);
  end if;

  insert into public.log_auditoria (usuario_id, acao, entidade, registro_id, detalhes, ip)
  values (null, 'assinar', 'assinatura', p_id::text, jsonb_build_object('hash', p_hash), p_ip);
  return v_destino;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'assinatura_abrir(text)',
    'assinatura_gerar_codigo(uuid, text)',
    'assinatura_confirmar_codigo(uuid, text)',
    'assinatura_concluir(uuid, timestamptz, inet, text, jsonb, jsonb, text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end;
$$;
