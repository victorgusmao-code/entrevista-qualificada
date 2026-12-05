-- Fase 6: indicadores da Gestão, configurações versionadas e gestão de usuários

-- ---------------------------------------------------------------
-- Indicadores (seção 9). Filtros: período de vigência, operadora, entrevistador.
-- ---------------------------------------------------------------
create or replace function public.indicadores(
  p_vigencia_de date default null,
  p_vigencia_ate date default null,
  p_operadora uuid default null,
  p_entrevistador uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_dias int;
  v jsonb;
begin
  if not public.tem_perfil('gestao') then
    raise exception 'Indicadores são exclusivos da Gestão' using errcode = '42501';
  end if;
  select coalesce((select (valor #>> '{}')::int from public.parametro where chave = 'dias_pendencia_parada'), 5) into v_dias;

  with base as (
    select b.id, b.criado_em, b.entrevistador_id, b.status_desde, s.codigo, s.nome as status_nome, s.final, s.ordem
      from public.beneficiario b
      join public.proposta p on p.id = b.proposta_id
      join public.status s on s.id = b.status_id
     where (p_vigencia_de is null or p.vigencia >= p_vigencia_de)
       and (p_vigencia_ate is null or p.vigencia <= p_vigencia_ate)
       and (p_operadora is null or p.operadora_id = p_operadora)
       and (p_entrevistador is null or b.entrevistador_id = p_entrevistador)
  ),
  entrevistados as (
    select distinct e.beneficiario_id as id from public.entrevista e join base on base.id = e.beneficiario_id where e.fim is not null
  ),
  hist as (
    select h.beneficiario_id, s.codigo, min(h.data_hora) as primeira
      from public.historico_status h join public.status s on s.id = h.status_novo_id
      join base on base.id = h.beneficiario_id
     group by h.beneficiario_id, s.codigo
  ),
  marcos as (
    select base.id, base.criado_em,
           (select primeira from hist where hist.beneficiario_id = base.id and codigo = 'agendada') as agendada,
           (select primeira from hist where hist.beneficiario_id = base.id and codigo = 'em_retificacao') as entrevistada,
           (select min(primeira) from hist where hist.beneficiario_id = base.id and codigo in ('concluida_com_cpt', 'concluida_sem_cpt')) as assinada
      from base
  ),
  ultima_decl as (
    select distinct on (d.beneficiario_id) d.beneficiario_id, d.id, d.numero_versao
      from public.declaracao d join base on base.id = d.beneficiario_id
     order by d.beneficiario_id, d.numero_versao desc
  ),
  retificados as (
    select distinct d.beneficiario_id as id
      from public.declaracao d
      join public.alteracao_declaracao a on a.declaracao_id = d.id
      join entrevistados en on en.id = d.beneficiario_id
     where d.numero_versao > 1
  ),
  com_dlp as (
    select distinct u.beneficiario_id as id
      from ultima_decl u join public.dlp x on x.declaracao_id = u.id and x.confirmada
      join entrevistados en on en.id = u.beneficiario_id
  ),
  ent_periodo as (
    select e.* from public.entrevista e join base on base.id = e.beneficiario_id
  )
  select jsonb_build_object(
    'dias_parado', v_dias,
    'volumes', jsonb_build_object(
      'cadastrados', (select count(*) from base),
      'entrevistados', (select count(*) from entrevistados),
      'dispensados', (select count(*) from base where codigo = 'dispensada'),
      'concluidos', (select count(*) from base where codigo in ('concluida_com_cpt', 'concluida_sem_cpt', 'concluida_inelegivel')),
      'com_cpt', (select count(*) from base where codigo = 'concluida_com_cpt'),
      'sem_cpt', (select count(*) from base where codigo = 'concluida_sem_cpt'),
      'em_aberto', (select count(*) from base where not final)
    ),
    'taxas', jsonb_build_object(
      'retificacao', (select round(100.0 * (select count(*) from retificados) / nullif((select count(*) from entrevistados), 0), 1)),
      'dlp', (select round(100.0 * (select count(*) from com_dlp) / nullif((select count(*) from entrevistados), 0), 1)),
      'cpt', (select round(100.0 * count(*) filter (where codigo = 'concluida_com_cpt') / nullif(count(*) filter (where codigo in ('concluida_com_cpt', 'concluida_sem_cpt')), 0), 1) from base),
      'sem_contato', (select round(100.0 * (select count(distinct beneficiario_id) from hist where codigo = 'sem_contato') / nullif((select count(*) from base), 0), 1)),
      'ausencia', (select round(100.0 * count(*) filter (where cancelada and motivo_cancelamento = 'faltou') / nullif(count(*) filter (where fim is not null or (cancelada and motivo_cancelamento = 'faltou')), 0), 1) from ent_periodo)
    ),
    'tempos_dias', jsonb_build_object(
      'cadastro_agendamento', (select round((avg(extract(epoch from agendada - criado_em)) / 86400)::numeric, 1) from marcos where agendada is not null),
      'agendamento_entrevista', (select round((avg(extract(epoch from entrevistada - agendada)) / 86400)::numeric, 1) from marcos where entrevistada is not null and agendada is not null),
      'entrevista_assinatura', (select round((avg(extract(epoch from assinada - entrevistada)) / 86400)::numeric, 1) from marcos where assinada is not null and entrevistada is not null)
    ),
    'dispensas_por_motivo', coalesce((
      select jsonb_agg(jsonb_build_object('motivo', m.nome, 'total', t.total) order by t.total desc, m.nome)
        from (select d.motivo_id, count(*) as total from public.dispensa d join base on base.id = d.beneficiario_id group by d.motivo_id) t
        join public.motivo_dispensa m on m.id = t.motivo_id
    ), '[]'::jsonb),
    'cids', coalesce((
      select jsonb_agg(jsonb_build_object('codigo', t.cid10, 'descricao', c.descricao, 'total', t.total) order by t.total desc, t.cid10)
        from (
          select x.cid10, count(distinct u.beneficiario_id) as total
            from ultima_decl u join public.dlp x on x.declaracao_id = u.id and x.confirmada
           group by x.cid10 order by count(distinct u.beneficiario_id) desc, x.cid10 limit 10
        ) t join public.cid10 c on c.codigo = t.cid10
    ), '[]'::jsonb),
    'parados_por_status', coalesce((
      select jsonb_agg(jsonb_build_object('status', t.status_nome, 'total', t.total) order by t.ordem)
        from (
          select status_nome, ordem, count(*) as total from base
           where not final and (current_date - (status_desde at time zone 'America/Sao_Paulo')::date) > v_dias
           group by status_nome, ordem
        ) t
    ), '[]'::jsonb),
    'por_status', coalesce((
      select jsonb_agg(jsonb_build_object('status', t.status_nome, 'total', t.total) order by t.ordem)
        from (select status_nome, ordem, count(*) as total from base group by status_nome, ordem) t
    ), '[]'::jsonb),
    'entrevistadores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', u.nome, 'equipe', u.equipe,
               'entrevistas', (select count(*) from ent_periodo e where e.entrevistador_id = u.id and e.fim is not null),
               'duracao_media_min', (select round((avg(extract(epoch from e.fim - e.inicio)) / 60)::numeric, 0) from ent_periodo e where e.entrevistador_id = u.id and e.fim is not null),
               'dias_ate_entrevista', (
                 select round((avg(extract(epoch from m.entrevistada - m.agendada)) / 86400)::numeric, 1)
                   from marcos m join base on base.id = m.id
                  where base.entrevistador_id = u.id and m.entrevistada is not null and m.agendada is not null),
               'pendencias', (select count(*) from base where base.entrevistador_id = u.id and not base.final),
               'parados', (select count(*) from base where base.entrevistador_id = u.id and not base.final
                             and (current_date - (base.status_desde at time zone 'America/Sao_Paulo')::date) > v_dias)
             ) order by u.nome)
        from public.usuario u
       where u.perfil in ('entrevistador', 'gestao')
         and (p_entrevistador is null or u.id = p_entrevistador)
         and (u.ativo or exists (select 1 from base where base.entrevistador_id = u.id))
    ), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke execute on function public.indicadores(date, date, uuid, uuid) from public, anon;
grant execute on function public.indicadores(date, date, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------
-- Configuração versionada: publicar uma nova versão desativa as anteriores da operadora.
-- ---------------------------------------------------------------
create or replace function public.publicar_versao(p_tipo text, p_operadora uuid, p_conteudo jsonb)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_versao int;
  v_item jsonb;
  v_ids text[] := '{}';
begin
  if not public.tem_perfil('gestao') then
    raise exception 'Somente a Gestão altera configurações' using errcode = '42501';
  end if;
  if p_tipo = 'declaracao' then
    if jsonb_typeof(p_conteudo) <> 'array' or jsonb_array_length(p_conteudo) = 0 then
      raise exception 'O modelo precisa de ao menos uma pergunta' using errcode = '22023';
    end if;
    for v_item in select * from jsonb_array_elements(p_conteudo) loop
      if coalesce(v_item ->> 'id', '') !~ '^[a-z0-9_]{1,20}$' or coalesce(trim(v_item ->> 'texto'), '') = ''
         or coalesce(v_item ->> 'tipo', '') not in ('sim_nao', 'texto', 'numero', 'data') then
        raise exception 'Pergunta inválida: código, texto e tipo são obrigatórios' using errcode = '22023';
      end if;
      if (v_item ->> 'id') = any(v_ids) then
        raise exception 'Código de pergunta repetido: %', v_item ->> 'id' using errcode = '22023';
      end if;
      v_ids := v_ids || (v_item ->> 'id');
    end loop;
    select coalesce(max(versao), 0) + 1 into v_versao from public.modelo_declaracao where operadora_id = p_operadora;
    update public.modelo_declaracao set ativo = false where operadora_id = p_operadora and ativo;
    insert into public.modelo_declaracao (operadora_id, versao, perguntas) values (p_operadora, v_versao, p_conteudo);
  elsif p_tipo = 'termo' then
    if jsonb_typeof(p_conteudo) <> 'string' or position('{{lista_dlp}}' in (p_conteudo #>> '{}')) = 0 then
      raise exception 'O texto do termo precisa conter {{lista_dlp}}' using errcode = '22023';
    end if;
    select coalesce(max(versao), 0) + 1 into v_versao from public.modelo_termo_cpt where operadora_id = p_operadora;
    update public.modelo_termo_cpt set ativo = false where operadora_id = p_operadora and ativo;
    insert into public.modelo_termo_cpt (operadora_id, versao, texto) values (p_operadora, v_versao, p_conteudo #>> '{}');
  elsif p_tipo = 'roteiro' then
    if jsonb_typeof(p_conteudo) <> 'array' or jsonb_array_length(p_conteudo) = 0 then
      raise exception 'O roteiro precisa de ao menos um item' using errcode = '22023';
    end if;
    select coalesce(max(versao), 0) + 1 into v_versao from public.roteiro where operadora_id = p_operadora;
    update public.roteiro set ativo = false where operadora_id = p_operadora and ativo;
    insert into public.roteiro (operadora_id, versao, itens) values (p_operadora, v_versao, p_conteudo);
  else
    raise exception 'Tipo de configuração desconhecido' using errcode = '22023';
  end if;
  return v_versao;
end;
$$;
revoke execute on function public.publicar_versao(text, uuid, jsonb) from public, anon;
grant execute on function public.publicar_versao(text, uuid, jsonb) to authenticated;

-- Status usados pelas regras do sistema não mudam de código nem de natureza (final/CPT)
create or replace function public.proteger_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Status não podem ser excluídos' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.codigo <> old.codigo or new.final <> old.final or new.conclusao_com_cpt is distinct from old.conclusao_com_cpt) then
    raise exception 'Código, status final e conclusão com CPT não podem ser alterados' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger status_proteger before update or delete on public.status
  for each row execute function public.proteger_status();

-- Parâmetro: texto vazio ou "null" vira null em JSON (ex.: prazos de retenção ainda indefinidos)
create or replace function public.salvar_parametro(p_chave text, p_valor text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v jsonb;
  t text := trim(coalesce(p_valor, ''));
begin
  if not public.tem_perfil('gestao') then
    raise exception 'Somente a Gestão altera parâmetros' using errcode = '42501';
  end if;
  if t = '' or lower(t) = 'null' then
    v := 'null'::jsonb;
  elsif t ~ '^-?[0-9]+([.,][0-9]+)?$' then
    v := to_jsonb(replace(t, ',', '.')::numeric);
  else
    v := to_jsonb(t);
  end if;
  update public.parametro set valor = v, atualizado_em = now() where chave = p_chave;
  if not found then
    raise exception 'Parâmetro inexistente' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.salvar_parametro(text, text) from public, anon;
grant execute on function public.salvar_parametro(text, text) to authenticated;
