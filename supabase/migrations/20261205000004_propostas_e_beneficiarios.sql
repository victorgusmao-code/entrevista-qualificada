-- Propostas e beneficiários: SOMENTE dados cadastrais e de andamento.
-- Nada de saúde nem texto livre aqui (o Comercial lê o andamento por view).

create table public.lote_importacao (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid not null references public.usuario (id),
  data_hora timestamptz not null default now(),
  arquivo text not null,
  linhas_total int not null default 0 check (linhas_total >= 0),
  linhas_ok int not null default 0 check (linhas_ok >= 0),
  linhas_erro int not null default 0 check (linhas_erro >= 0)
);
create index lote_importacao_autor_idx on public.lote_importacao (autor_id);

create table public.proposta (
  id uuid primary key default gen_random_uuid(),
  numero_planium text not null unique check (length(trim(numero_planium)) > 0),
  operadora_id uuid not null references public.operadora (id),
  vigencia date not null,
  vendedor text,
  corretora text,
  origem public.origem_proposta not null,
  lote_importacao_id uuid references public.lote_importacao (id),
  criado_por uuid references public.usuario (id),
  criado_em timestamptz not null default now(),
  check ((origem = 'importacao') = (lote_importacao_id is not null))
);
create index proposta_operadora_vigencia_idx on public.proposta (operadora_id, vigencia);
create index proposta_vigencia_idx on public.proposta (vigencia);
create index proposta_lote_idx on public.proposta (lote_importacao_id);

create table public.beneficiario (
  id uuid primary key default gen_random_uuid(),
  proposta_id uuid not null references public.proposta (id) on delete restrict,
  tipo public.tipo_beneficiario not null,
  nome text not null check (length(trim(nome)) > 0),
  cpf char(11) not null check (public.cpf_valido(cpf)),
  data_nascimento date not null check (data_nascimento <= current_date),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  telefone text check (telefone is null or telefone ~ '^[0-9]{10,11}$'),
  status_id uuid not null references public.status (id),
  status_desde timestamptz not null default now(),
  entrevistador_id uuid references public.usuario (id),
  -- calculado pela triagem (no servidor), não expõe o motivo de saúde
  sugere_entrevista boolean,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (proposta_id, cpf),
  check (tipo = 'dependente' or (email is not null and telefone is not null))
);
create index beneficiario_proposta_idx on public.beneficiario (proposta_id);
create index beneficiario_status_entrevistador_idx on public.beneficiario (status_id, entrevistador_id);
create index beneficiario_entrevistador_idx on public.beneficiario (entrevistador_id);
create index beneficiario_cpf_idx on public.beneficiario (cpf);
create index beneficiario_status_desde_idx on public.beneficiario (status_desde);

create trigger beneficiario_atualizado_em
  before update on public.beneficiario
  for each row execute function public.tocar_atualizado_em();
