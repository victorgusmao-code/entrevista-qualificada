-- Cadastros configuráveis pela Gestão

create table public.operadora (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.modelo_declaracao (
  id uuid primary key default gen_random_uuid(),
  operadora_id uuid not null references public.operadora (id),
  versao int not null check (versao > 0),
  -- lista ordenada: [{"id": "p1", "texto": "...", "tipo": "sim_nao" | "texto" | "numero" | "data"}]
  perguntas jsonb not null check (jsonb_typeof(perguntas) = 'array'),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (operadora_id, versao)
);
create index modelo_declaracao_operadora_idx on public.modelo_declaracao (operadora_id);

create table public.modelo_termo_cpt (
  id uuid primary key default gen_random_uuid(),
  operadora_id uuid not null references public.operadora (id),
  versao int not null check (versao > 0),
  -- variáveis: {{nome}} {{cpf}} {{proposta}} {{operadora}} {{lista_dlp}}
  texto text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (operadora_id, versao)
);
create index modelo_termo_cpt_operadora_idx on public.modelo_termo_cpt (operadora_id);

create table public.roteiro (
  id uuid primary key default gen_random_uuid(),
  operadora_id uuid not null references public.operadora (id),
  versao int not null check (versao > 0),
  itens jsonb not null check (jsonb_typeof(itens) = 'array'),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (operadora_id, versao)
);
create index roteiro_operadora_idx on public.roteiro (operadora_id);

create table public.status (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[a-z_]+$'),
  nome text not null unique,
  ordem int not null,
  final boolean not null default false,
  visivel_comercial boolean not null default true,
  -- true = Concluída com CPT, false = Concluída sem CPT, null = não se aplica
  conclusao_com_cpt boolean
);

create table public.transicao_status (
  status_origem_id uuid not null references public.status (id) on delete cascade,
  status_destino_id uuid not null references public.status (id) on delete cascade,
  primary key (status_origem_id, status_destino_id),
  check (status_origem_id <> status_destino_id)
);
create index transicao_status_destino_idx on public.transicao_status (status_destino_id);

create table public.motivo_dispensa (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true
);

create table public.regra_triagem (
  id uuid primary key default gen_random_uuid(),
  operadora_id uuid references public.operadora (id),
  descricao text not null,
  condicao jsonb not null,
  ativa boolean not null default true
);
create index regra_triagem_operadora_idx on public.regra_triagem (operadora_id);

-- Parâmetros provisórios (prazos, limites) editáveis pela Gestão
create table public.parametro (
  chave text primary key,
  valor jsonb not null,
  descricao text not null,
  atualizado_em timestamptz not null default now()
);
create trigger parametro_atualizado_em
  before update on public.parametro
  for each row execute function public.tocar_atualizado_em();

-- Tabela oficial CID-10 (DATASUS)
create table public.cid10 (
  codigo text primary key check (codigo ~ '^[A-Z][0-9]{2}(\.?[0-9X])?$'),
  descricao text not null
);
create index cid10_codigo_trgm_idx on public.cid10 using gin (codigo extensions.gin_trgm_ops);
create index cid10_descricao_trgm_idx on public.cid10 using gin (public.f_unaccent(lower(descricao)) extensions.gin_trgm_ops);

-- Busca de CID-10 por código ou nome (sem acento, sem caixa)
create or replace function public.buscar_cid10(termo text, limite int default 20)
returns setof public.cid10
language sql
stable
set search_path = ''
as $$
  select c.*
  from public.cid10 c
  where c.codigo ilike replace(upper(trim(termo)), '.', '') || '%'
     or public.f_unaccent(lower(c.descricao)) operator(extensions.%) public.f_unaccent(lower(trim(termo)))
     or public.f_unaccent(lower(c.descricao)) like '%' || public.f_unaccent(lower(trim(termo))) || '%'
  order by
    (c.codigo ilike replace(upper(trim(termo)), '.', '') || '%') desc,
    extensions.similarity(public.f_unaccent(lower(c.descricao)), public.f_unaccent(lower(trim(termo)))) desc,
    c.codigo
  limit least(greatest(limite, 1), 50)
$$;
