-- Fase 2: entrada de propostas, triagem, fila e pré-requisitos de status

-- Uma proposta tem no máximo um titular
create unique index beneficiario_um_titular_idx on public.beneficiario (proposta_id) where tipo = 'titular';
create index beneficiario_nome_trgm_idx on public.beneficiario using gin (lower(nome) extensions.gin_trgm_ops);
create index proposta_numero_trgm_idx on public.proposta using gin (lower(numero_planium) extensions.gin_trgm_ops);

-- ---------------------------------------------------------------
-- Atribuição: Entrevistador só assume para si quem está sem entrevistador.
-- Reatribuir (trocar ou tirar o entrevistador) é da Gestão.
-- ---------------------------------------------------------------
create or replace function public.proteger_atribuicao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.entrevistador_id is not distinct from old.entrevistador_id or auth.uid() is null then
    return new;
  end if;
  if public.perfil_atual() = 'gestao' then
    if new.entrevistador_id is not null and not exists (
      select 1 from public.usuario where id = new.entrevistador_id and perfil in ('entrevistador', 'gestao') and ativo
    ) then
      raise exception 'Só é possível atribuir a um entrevistador ativo' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.entrevistador_id is null and new.entrevistador_id = auth.uid() then
    return new;
  end if;
  raise exception 'Somente a Gestão pode reatribuir beneficiários' using errcode = '42501';
end;
$$;

create trigger beneficiario_proteger_atribuicao
  before update of entrevistador_id on public.beneficiario
  for each row execute function public.proteger_atribuicao();

-- Dados que identificam o beneficiário na proposta não mudam depois do cadastro
create or replace function public.proteger_identidade_beneficiario()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.proposta_id <> old.proposta_id or new.cpf <> old.cpf or new.tipo <> old.tipo then
    raise exception 'Proposta, CPF e tipo do beneficiário não podem ser alterados' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger beneficiario_proteger_identidade
  before update on public.beneficiario
  for each row execute function public.proteger_identidade_beneficiario();

-- ---------------------------------------------------------------
-- Triagem: sugere quem precisa de entrevista a partir das regras ativas
-- Condições suportadas (jsonb):
--   {"tipo": "alguma_resposta", "valor": "sim"}
--   {"tipo": "imc_minimo", "valor": 35, "peso": "p8", "altura": "p9"}   (altura em cm)
--   {"tipo": "idade_minima", "valor": 59}
-- ---------------------------------------------------------------
create or replace function public.regras_triagem_atendidas(p_beneficiario uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_benef record;
  v_respostas jsonb;
  v_regra record;
  v_atendidas text[] := '{}';
  v_peso numeric;
  v_altura numeric;
begin
  if auth.uid() is not null and not public.pode_ver_saude(p_beneficiario) then
    raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
  end if;

  select b.data_nascimento, p.operadora_id into v_benef
  from public.beneficiario b join public.proposta p on p.id = b.proposta_id
  where b.id = p_beneficiario;
  if not found then
    return null;
  end if;

  select d.respostas into v_respostas
  from public.declaracao d where d.beneficiario_id = p_beneficiario and d.numero_versao = 1;

  for v_regra in
    select r.descricao, r.condicao from public.regra_triagem r
    where r.ativa and (r.operadora_id is null or r.operadora_id = v_benef.operadora_id)
  loop
    case v_regra.condicao ->> 'tipo'
      when 'idade_minima' then
        if extract(year from age(current_date, v_benef.data_nascimento)) >= (v_regra.condicao ->> 'valor')::numeric then
          v_atendidas := v_atendidas || v_regra.descricao;
        end if;
      when 'alguma_resposta' then
        if v_respostas is not null and exists (
          select 1 from jsonb_each_text(v_respostas) e
          where lower(trim(e.value)) = lower(v_regra.condicao ->> 'valor')
        ) then
          v_atendidas := v_atendidas || v_regra.descricao;
        end if;
      when 'imc_minimo' then
        begin
          v_peso := replace(v_respostas ->> (v_regra.condicao ->> 'peso'), ',', '.')::numeric;
          v_altura := replace(v_respostas ->> (v_regra.condicao ->> 'altura'), ',', '.')::numeric;
          if v_altura > 3 then v_altura := v_altura / 100; end if; -- cm para m
          if v_peso > 0 and v_altura > 0
             and v_peso / (v_altura * v_altura) >= (v_regra.condicao ->> 'valor')::numeric then
            v_atendidas := v_atendidas || v_regra.descricao;
          end if;
        exception when others then
          null; -- resposta não numérica: regra não se aplica
        end;
      else
        null;
    end case;
  end loop;

  return v_atendidas;
end;
$$;

-- Recalcula e grava a sugestão. null = sem declaração e sem regra atendida (não dá para saber).
create or replace function public.atualizar_triagem(p_beneficiario uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_regras text[] := public.regras_triagem_atendidas(p_beneficiario);
  v_tem_declaracao boolean := exists (
    select 1 from public.declaracao where beneficiario_id = p_beneficiario and numero_versao = 1
  );
  v_sugere boolean;
begin
  v_sugere := case
    when cardinality(v_regras) > 0 then true
    when v_tem_declaracao then false
    else null
  end;
  update public.beneficiario set sugere_entrevista = v_sugere
  where id = p_beneficiario and sugere_entrevista is distinct from v_sugere;
  return v_sugere;
end;
$$;

create or replace function public.triagem_apos_beneficiario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.atualizar_triagem(new.id);
  return null;
end;
$$;

create trigger beneficiario_triagem
  after insert on public.beneficiario
  for each row execute function public.triagem_apos_beneficiario();

create or replace function public.triagem_apos_declaracao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.numero_versao = 1 then
    perform public.atualizar_triagem(new.beneficiario_id);
  end if;
  return null;
end;
$$;

create trigger declaracao_triagem
  after insert on public.declaracao
  for each row execute function public.triagem_apos_declaracao();

-- Reavaliar todos (após a Gestão mudar regras)
create or replace function public.reavaliar_triagem_todos()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total int := 0;
begin
  if not public.tem_perfil('gestao') then
    raise exception 'Somente a Gestão pode reavaliar a triagem' using errcode = '42501';
  end if;
  for v_id in
    select b.id from public.beneficiario b join public.status s on s.id = b.status_id where not s.final
  loop
    perform public.atualizar_triagem(v_id);
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

-- ---------------------------------------------------------------
-- Cadastro de propostas (manual ou importação) em uma transação.
-- Roda com os direitos de quem chama: o RLS continua valendo.
-- p_propostas: [{numero_planium, operadora_id, vigencia, vendedor, corretora,
--                beneficiarios: [{tipo, nome, cpf, data_nascimento, email, telefone, respostas}]}]
-- Proposta existente não é duplicada: beneficiário novo é acrescentado; CPF já existente é ignorado.
-- ---------------------------------------------------------------
create or replace function public.registrar_propostas(
  p_origem public.origem_proposta,
  p_propostas jsonb,
  p_arquivo text default null,
  p_linhas_total int default null,
  p_linhas_erro int default 0
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lote uuid;
  v_prop jsonb;
  v_benef jsonb;
  v_proposta_id uuid;
  v_operadora_existente uuid;
  v_benef_id uuid;
  v_modelo uuid;
  v_propostas_novas int := 0;
  v_propostas_existentes int := 0;
  v_benef_novos int := 0;
  v_ignorados jsonb := '[]'::jsonb;
begin
  if not public.tem_perfil('entrevistador', 'gestao') then
    raise exception 'Sem permissão para cadastrar propostas' using errcode = '42501';
  end if;
  if jsonb_typeof(p_propostas) <> 'array' or jsonb_array_length(p_propostas) = 0 then
    raise exception 'Nenhuma proposta informada' using errcode = '22023';
  end if;

  if p_origem = 'importacao' then
    insert into public.lote_importacao (autor_id, arquivo, linhas_total, linhas_erro)
    values (auth.uid(), coalesce(p_arquivo, 'planilha'), coalesce(p_linhas_total, 0), coalesce(p_linhas_erro, 0))
    returning id into v_lote;
  end if;

  for v_prop in select * from jsonb_array_elements(p_propostas) loop
    select id, operadora_id into v_proposta_id, v_operadora_existente
    from public.proposta where numero_planium = trim(v_prop ->> 'numero_planium');

    if v_proposta_id is null then
      insert into public.proposta (numero_planium, operadora_id, vigencia, vendedor, corretora, origem, lote_importacao_id, criado_por)
      values (
        trim(v_prop ->> 'numero_planium'),
        (v_prop ->> 'operadora_id')::uuid,
        (v_prop ->> 'vigencia')::date,
        nullif(trim(v_prop ->> 'vendedor'), ''),
        nullif(trim(v_prop ->> 'corretora'), ''),
        p_origem,
        v_lote,
        auth.uid()
      )
      returning id, operadora_id into v_proposta_id, v_operadora_existente;
      v_propostas_novas := v_propostas_novas + 1;
    else
      if v_operadora_existente <> (v_prop ->> 'operadora_id')::uuid then
        raise exception 'A proposta % já existe com outra operadora', v_prop ->> 'numero_planium' using errcode = '23514';
      end if;
      v_propostas_existentes := v_propostas_existentes + 1;
    end if;

    select m.id into v_modelo from public.modelo_declaracao m
    where m.operadora_id = v_operadora_existente and m.ativo
    order by m.versao desc limit 1;

    for v_benef in select * from jsonb_array_elements(v_prop -> 'beneficiarios') loop
      if exists (
        select 1 from public.beneficiario
        where proposta_id = v_proposta_id and cpf = (v_benef ->> 'cpf')
      ) then
        v_ignorados := v_ignorados || jsonb_build_object(
          'numero_planium', v_prop ->> 'numero_planium', 'cpf', v_benef ->> 'cpf', 'motivo', 'Beneficiário já cadastrado na proposta');
        continue;
      end if;

      insert into public.beneficiario (proposta_id, tipo, nome, cpf, data_nascimento, email, telefone)
      values (
        v_proposta_id,
        (v_benef ->> 'tipo')::public.tipo_beneficiario,
        trim(v_benef ->> 'nome'),
        v_benef ->> 'cpf',
        (v_benef ->> 'data_nascimento')::date,
        nullif(lower(trim(v_benef ->> 'email')), ''),
        nullif(trim(v_benef ->> 'telefone'), '')
      )
      returning id into v_benef_id;
      v_benef_novos := v_benef_novos + 1;

      if jsonb_typeof(v_benef -> 'respostas') = 'object' and v_benef -> 'respostas' <> '{}'::jsonb then
        if v_modelo is null then
          raise exception 'A operadora da proposta % não tem modelo de declaração ativo', v_prop ->> 'numero_planium'
            using errcode = '23514';
        end if;
        insert into public.declaracao (beneficiario_id, modelo_id, numero_versao, origem, respostas, criado_por)
        values (v_benef_id, v_modelo, 1, 'original', v_benef -> 'respostas', auth.uid());
      end if;
    end loop;

    if not exists (select 1 from public.beneficiario where proposta_id = v_proposta_id and tipo = 'titular') then
      raise exception 'A proposta % precisa de um titular', v_prop ->> 'numero_planium' using errcode = '23514';
    end if;
  end loop;

  if v_lote is not null then
    update public.lote_importacao set linhas_ok = v_benef_novos where id = v_lote;
  end if;

  return jsonb_build_object(
    'lote_id', v_lote,
    'propostas_novas', v_propostas_novas,
    'propostas_existentes', v_propostas_existentes,
    'beneficiarios_novos', v_benef_novos,
    'ignorados', v_ignorados
  );
end;
$$;

revoke execute on function public.registrar_propostas(public.origem_proposta, jsonb, text, int, int) from public, anon;
grant execute on function public.registrar_propostas(public.origem_proposta, jsonb, text, int, int) to authenticated;

-- ---------------------------------------------------------------
-- mudar_status com pré-requisitos por status (o registro que justifica a mudança
-- precisa existir). Reabertura de status final pela Gestão dispensa pré-requisitos.
-- ---------------------------------------------------------------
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
  v_atual_codigo text;
  v_final boolean;
  v_desde timestamptz;
  v_destino uuid;
  v_falta text;
begin
  if not v_sistema then
    if v_perfil is null or v_perfil not in ('entrevistador', 'gestao') then
      raise exception 'Sem permissão para mudar status' using errcode = '42501';
    end if;
    if not public.pode_ver_saude(p_beneficiario) then
      raise exception 'Beneficiário fora do seu escopo' using errcode = '42501';
    end if;
  end if;

  select b.status_id, s.codigo, s.final, b.status_desde into v_atual, v_atual_codigo, v_final, v_desde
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
    if v_sistema or v_perfil <> 'gestao' then
      raise exception 'Somente a Gestão pode reabrir um status final' using errcode = '42501';
    end if;
    if coalesce(trim(p_justificativa), '') = '' then
      raise exception 'Justificativa obrigatória para reabrir um status final' using errcode = '22023';
    end if;
  else
    if not exists (
      select 1 from public.transicao_status
      where status_origem_id = v_atual and status_destino_id = v_destino
    ) then
      raise exception 'Transição de status não permitida' using errcode = '22023';
    end if;

    v_falta := case p_destino
      when 'sem_contato' then case when not exists (
          select 1 from public.tentativa_contato
          where beneficiario_id = p_beneficiario and resultado <> 'sucesso' and data_hora >= v_desde
        ) then 'Registre a tentativa de contato sem sucesso antes de marcar "Sem contato"' end
      when 'agendada' then case when not exists (
          select 1 from public.entrevista
          where beneficiario_id = p_beneficiario and not cancelada and fim is null and criado_em >= v_desde
        ) then 'Crie o agendamento da entrevista antes de marcar "Agendada"' end
      when 'dispensada' then case when not exists (
          select 1 from public.dispensa where beneficiario_id = p_beneficiario and data_hora >= v_desde
        ) then 'Registre a dispensa com o motivo antes de marcar "Dispensada"' end
      when 'em_retificacao' then case
        when v_atual_codigo = 'agendada' and not exists (
          select 1 from public.entrevista
          where beneficiario_id = p_beneficiario and not cancelada and fim is not null and gravacao_path is not null
        ) then 'Conclua a entrevista com a gravação anexada antes de iniciar a retificação' end
      when 'aguardando_assinatura' then case when not exists (
          select 1 from public.assinatura
          where beneficiario_id = p_beneficiario and status = 'enviada' and enviado_em >= v_desde
        ) then 'Envie os documentos para assinatura antes de marcar "Aguardando assinatura"' end
      when 'concluida_sem_cpt' then case when not exists (
          select 1 from public.assinatura
          where beneficiario_id = p_beneficiario and status = 'assinada' and termo_cpt_id is null
        ) then 'A conclusão sem CPT exige a assinatura do beneficiário' end
      when 'concluida_com_cpt' then case when not exists (
          select 1 from public.assinatura
          where beneficiario_id = p_beneficiario and status = 'assinada' and termo_cpt_id is not null
        ) then 'A conclusão com CPT exige a assinatura da declaração e do termo' end
      when 'concluida_inelegivel' then case when coalesce(trim(p_justificativa), '') = ''
        then 'Informe a justificativa da ausência de elegibilidade' end
      when 'reagendada_ausente' then case when coalesce(trim(p_justificativa), '') = ''
        then 'Informe se o beneficiário faltou ou pediu nova data' end
      else null
    end;
    if v_falta is not null then
      raise exception '%', v_falta using errcode = '23514';
    end if;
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

-- Destinos possíveis a partir do status atual (para a tela)
create or replace function public.destinos_status(p_beneficiario uuid)
returns table (codigo text, nome text, reabertura boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.codigo, d.nome, false
  from public.beneficiario b
  join public.transicao_status t on t.status_origem_id = b.status_id
  join public.status d on d.id = t.status_destino_id
  join public.status a on a.id = b.status_id
  where b.id = p_beneficiario and not a.final
  union all
  select d.codigo, d.nome, true
  from public.beneficiario b
  join public.status a on a.id = b.status_id
  join public.status d on d.id <> b.status_id
  where b.id = p_beneficiario and a.final and public.tem_perfil('gestao')
$$;

-- ---------------------------------------------------------------
-- Fila: só o escopo de quem consulta (Entrevistador: próprios, equipe e sem entrevistador)
-- ---------------------------------------------------------------
create view public.vw_fila
with (security_invoker = true)
as
select
  b.id,
  b.nome,
  b.tipo,
  b.cpf,
  b.data_nascimento,
  b.sugere_entrevista,
  b.status_desde,
  (current_date - (b.status_desde at time zone 'America/Sao_Paulo')::date) as dias_no_status,
  b.entrevistador_id,
  u.nome as entrevistador_nome,
  u.equipe as entrevistador_equipe,
  p.id as proposta_id,
  p.numero_planium,
  p.vigencia,
  p.operadora_id,
  o.nome as operadora,
  s.codigo as status_codigo,
  s.nome as status,
  s.final as status_final,
  s.ordem as status_ordem,
  (
    select e.data_agendada from public.entrevista e
    where e.beneficiario_id = b.id and not e.cancelada and e.fim is null
    order by e.data_agendada limit 1
  ) as proxima_entrevista
from public.beneficiario b
join public.proposta p on p.id = b.proposta_id
join public.operadora o on o.id = p.operadora_id
join public.status s on s.id = b.status_id
left join public.usuario u on u.id = b.entrevistador_id
where (select public.perfil_atual()) = 'gestao'
   or (
     (select public.perfil_atual()) = 'entrevistador'
     and (
       b.entrevistador_id is null
       or b.entrevistador_id = (select auth.uid())
       or (u.equipe is not null and u.equipe = (select public.equipe_atual()))
     )
   );

revoke all on public.vw_fila from anon, public;
grant select on public.vw_fila to authenticated;

revoke execute on all functions in schema public from anon;
