-- Fase 7: endurecimento
-- 1. Funções do schema public deixam de ser executáveis pelo papel anon (a chave anon é pública).
-- 2. Verificação em duas etapas (TOTP): quem ativou só tem perfil (e portanto acesso a dados)
--    com sessão aal2. Vale para qualquer chamada direta à API, não só para as telas.
-- 3. Rotina de retenção e descarte de gravações e documentos.

-- ---------------------------------------------------------------------------
-- 1. Nada executável pelo anon
-- ---------------------------------------------------------------------------
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and has_function_privilege('anon', p.oid, 'execute')
  loop
    -- quem já executava (authenticated, service_role) continua executando
    if has_function_privilege('authenticated', f.assinatura, 'execute') then
      execute format('grant execute on function %s to authenticated', f.assinatura);
    end if;
    execute format('grant execute on function %s to service_role', f.assinatura);
    execute format('revoke execute on function %s from public, anon', f.assinatura);
  end loop;
end $$;

alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;

-- ---------------------------------------------------------------------------
-- 2. Verificação em duas etapas
-- ---------------------------------------------------------------------------
create or replace function public.sessao_com_2fa_valida()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'aal') = 'aal2', false)
      or not exists (
        select 1 from auth.mfa_factors f
         where f.user_id = auth.uid() and f.status = 'verified'
      )
$$;

create or replace function public.perfil_atual()
returns public.perfil
language sql
stable
security definer
set search_path = ''
as $$
  select u.perfil
    from public.usuario u
   where u.id = auth.uid()
     and u.ativo
     and public.sessao_com_2fa_valida()
$$;

create or replace function public.equipe_atual()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.equipe
    from public.usuario u
   where u.id = auth.uid()
     and u.ativo
     and public.sessao_com_2fa_valida()
$$;

revoke execute on function public.sessao_com_2fa_valida() from public, anon;
grant execute on function public.sessao_com_2fa_valida() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Retenção e descarte
-- ---------------------------------------------------------------------------
-- Conta o prazo a partir da entrada do beneficiário no status final atual.
-- Só beneficiários em status final entram na rotina. Prazo "null" = não descartar.
create index if not exists descarte_registro_caminho_idx on public.descarte_registro (caminho);
create index if not exists historico_status_benef_idx on public.historico_status (beneficiario_id, data_hora desc);

create or replace function public.retencao_pendentes(p_agora timestamptz default now(), p_limite int default 500)
returns table (bucket text, caminho text, beneficiario_id uuid, motivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meses_grav numeric;
  v_meses_doc numeric;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Somente a rotina do servidor executa a retenção' using errcode = '42501';
  end if;

  select (valor #>> '{}')::numeric into v_meses_grav
    from public.parametro where chave = 'retencao_gravacoes_meses' and jsonb_typeof(valor) <> 'null';
  select (valor #>> '{}')::numeric into v_meses_doc
    from public.parametro where chave = 'retencao_documentos_meses' and jsonb_typeof(valor) <> 'null';

  return query
  with finais as (
    select b.id,
           (select max(h.data_hora) from public.historico_status h
             where h.beneficiario_id = b.id and h.status_novo_id = b.status_id) as desde
      from public.beneficiario b
      join public.status s on s.id = b.status_id
     where s.final
  ),
  prazos as (
    select 'gravacoes'::text as bkt, v_meses_grav as meses where v_meses_grav is not null
    union all
    select 'documentos', v_meses_doc where v_meses_doc is not null
  )
  select o.bucket_id::text, o.name::text, f.id,
         format('Retenção de %s meses após o status final (%s)', p.meses,
                to_char(f.desde at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'))
    from storage.objects o
    join prazos p on p.bkt = o.bucket_id
    join finais f on f.id::text = split_part(o.name, '/', 1)
   where f.desde is not null
     and f.desde + make_interval(days => (p.meses * 30)::int) <= p_agora
     and not exists (select 1 from public.descarte_registro d where d.caminho = o.bucket_id || '/' || o.name)
   order by f.desde, o.name
   limit greatest(p_limite, 1);
end $$;

-- Registra o que a rotina apagou do Storage (uma linha por arquivo) e um resumo no log.
-- p_itens: [{"bucket": "...", "caminho": "...", "beneficiario_id": "...", "motivo": "..."}]
create or replace function public.retencao_registrar(p_itens jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qtd int;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Somente a rotina do servidor registra descartes' using errcode = '42501';
  end if;
  if jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Lista de itens inválida' using errcode = '22023';
  end if;

  insert into public.descarte_registro (entidade, registro_id, caminho, motivo)
  select i ->> 'bucket', i ->> 'beneficiario_id', (i ->> 'bucket') || '/' || (i ->> 'caminho'), i ->> 'motivo'
    from jsonb_array_elements(p_itens) i;
  get diagnostics v_qtd = row_count;

  if v_qtd > 0 then
    insert into public.log_auditoria (usuario_id, acao, entidade, registro_id, detalhes)
    values (null, 'descarte_retencao', 'storage', null, jsonb_build_object('arquivos', v_qtd));
  end if;
  return v_qtd;
end $$;

revoke execute on function public.retencao_pendentes(timestamptz, int) from public, anon, authenticated;
revoke execute on function public.retencao_registrar(jsonb) from public, anon, authenticated;
grant execute on function public.retencao_pendentes(timestamptz, int) to service_role;
grant execute on function public.retencao_registrar(jsonb) to service_role;
