-- Painel comercial: só colunas cadastrais e de andamento.
-- A view roda com os direitos do dono (bypass de RLS) e filtra pelo perfil de quem consulta,
-- por isso o Comercial não precisa (e não tem) acesso direto às tabelas de proposta/beneficiário.

create or replace function public.mascarar_cpf(cpf text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '***.' || substr(cpf, 4, 3) || '.' || substr(cpf, 7, 3) || '-**'
$$;

create view public.vw_andamento_comercial
with (security_invoker = false, security_barrier = true)
as
select
  b.id as beneficiario_id,
  p.id as proposta_id,
  p.numero_planium,
  o.nome as operadora,
  p.vigencia,
  p.vendedor,
  p.corretora,
  b.tipo,
  b.nome,
  public.mascarar_cpf(b.cpf) as cpf_mascarado,
  s.codigo as status_codigo,
  s.nome as status,
  s.final as status_final,
  s.conclusao_com_cpt,
  b.status_desde,
  (current_date - (b.status_desde at time zone 'America/Sao_Paulo')::date) as dias_no_status,
  (
    select e.data_agendada from public.entrevista e
    where e.beneficiario_id = b.id and not e.cancelada
    order by e.data_agendada desc limit 1
  ) as data_agendamento,
  -- motivo de pendência como CATEGORIA (nome do status), nunca texto livre
  case when s.final then null else s.nome end as motivo_pendencia,
  u.nome as entrevistador
from public.beneficiario b
join public.proposta p on p.id = b.proposta_id
join public.operadora o on o.id = p.operadora_id
join public.status s on s.id = b.status_id
left join public.usuario u on u.id = b.entrevistador_id
where s.visivel_comercial
  and (select public.tem_perfil('comercial', 'gestao'));

revoke all on public.vw_andamento_comercial from anon, public;
grant select on public.vw_andamento_comercial to authenticated;
