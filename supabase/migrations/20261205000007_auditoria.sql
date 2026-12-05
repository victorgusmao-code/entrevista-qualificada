-- Log de auditoria: SOMENTE INSERT.
create table public.log_auditoria (
  id bigint generated always as identity primary key,
  usuario_id uuid,
  acao text not null,
  entidade text not null,
  registro_id text,
  ip inet,
  detalhes jsonb,
  data_hora timestamptz not null default now()
);
create index log_auditoria_entidade_idx on public.log_auditoria (entidade, registro_id);
create index log_auditoria_usuario_idx on public.log_auditoria (usuario_id, data_hora desc);
create index log_auditoria_data_idx on public.log_auditoria (data_hora desc);

create or replace function public.bloquear_alteracao_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O log de auditoria não pode ser alterado nem excluído' using errcode = '42501';
end;
$$;

create trigger log_auditoria_sem_update_delete
  before update or delete on public.log_auditoria
  for each row execute function public.bloquear_alteracao_log();

create trigger log_auditoria_sem_truncate
  before truncate on public.log_auditoria
  for each statement execute function public.bloquear_alteracao_log();

-- Registro feito pela aplicação (visualizações, downloads, envios).
-- O usuário é sempre o da sessão; não dá para registrar em nome de outro.
create or replace function public.registrar_auditoria(
  p_acao text,
  p_entidade text,
  p_registro_id text default null,
  p_detalhes jsonb default null,
  p_ip inet default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.perfil_atual() is null then
    raise exception 'Usuário inativo ou sem cadastro' using errcode = '42501';
  end if;
  insert into public.log_auditoria (usuario_id, acao, entidade, registro_id, detalhes, ip)
  values (auth.uid(), p_acao, p_entidade, p_registro_id, p_detalhes, p_ip);
end;
$$;

-- Auditoria automática de escrita nas tabelas sensíveis.
-- Não copia o conteúdo (dados de saúde) para o log, só o que mudou de coluna.
create or replace function public.auditar_escrita()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_registro jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_colunas jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(n.key), '[]'::jsonb) into v_colunas
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from (to_jsonb(old) -> n.key);
  end if;
  insert into public.log_auditoria (usuario_id, acao, entidade, registro_id, detalhes)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce(v_registro ->> 'id', v_registro ->> 'chave', v_registro ->> 'codigo'),
    case when v_colunas is not null then jsonb_build_object('colunas', v_colunas) end
  );
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'usuario', 'operadora', 'modelo_declaracao', 'modelo_termo_cpt', 'roteiro', 'status',
    'motivo_dispensa', 'regra_triagem', 'parametro', 'lote_importacao', 'proposta', 'beneficiario',
    'declaracao', 'alteracao_declaracao', 'dlp', 'entrevista', 'tentativa_contato', 'dispensa',
    'termo_cpt', 'assinatura'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.auditar_escrita()',
      t || '_auditoria', t
    );
  end loop;
end;
$$;

create or replace function public.auditar_transicao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.log_auditoria (usuario_id, acao, entidade, registro_id, detalhes)
  values (
    auth.uid(), lower(tg_op), 'transicao_status', null,
    case when tg_op = 'DELETE'
      then jsonb_build_object('origem', old.status_origem_id, 'destino', old.status_destino_id)
      else jsonb_build_object('origem', new.status_origem_id, 'destino', new.status_destino_id) end
  );
  return null;
end;
$$;

create trigger transicao_status_auditoria
  after insert or delete on public.transicao_status
  for each row execute function public.auditar_transicao();
