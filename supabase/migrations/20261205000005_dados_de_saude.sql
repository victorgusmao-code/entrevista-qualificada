-- Dados de saúde e registros com texto livre.
-- Só Entrevistador (escopo da equipe) e Gestão leem estas tabelas (ver RLS).

create table public.declaracao (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  modelo_id uuid not null references public.modelo_declaracao (id),
  numero_versao int not null check (numero_versao > 0),
  origem public.origem_declaracao not null,
  -- {"p1": "sim", "p2": "..."} pelas ids das perguntas do modelo
  respostas jsonb not null default '{}'::jsonb check (jsonb_typeof(respostas) = 'object'),
  -- PDF da declaração original, quando anexada em vez de digitada
  anexo_path text,
  criado_por uuid references public.usuario (id),
  criado_em timestamptz not null default now(),
  bloqueada boolean not null default false,
  unique (beneficiario_id, numero_versao),
  check ((numero_versao = 1) = (origem = 'original'))
);
create index declaracao_beneficiario_idx on public.declaracao (beneficiario_id);
create index declaracao_modelo_idx on public.declaracao (modelo_id);
create index declaracao_criado_por_idx on public.declaracao (criado_por);

create table public.alteracao_declaracao (
  id uuid primary key default gen_random_uuid(),
  declaracao_id uuid not null references public.declaracao (id) on delete restrict,
  pergunta text not null,
  valor_anterior text,
  valor_novo text,
  motivo text not null check (length(trim(motivo)) > 0),
  minuto_gravacao text check (minuto_gravacao is null or minuto_gravacao ~ '^[0-9]{1,3}:[0-5][0-9]$'),
  autor_id uuid not null references public.usuario (id),
  data_hora timestamptz not null default now()
);
create index alteracao_declaracao_declaracao_idx on public.alteracao_declaracao (declaracao_id);
create index alteracao_declaracao_autor_idx on public.alteracao_declaracao (autor_id);

-- RN06: DLP confirmada exige CID-10 válido da tabela oficial
create table public.dlp (
  id uuid primary key default gen_random_uuid(),
  declaracao_id uuid not null references public.declaracao (id) on delete restrict,
  descricao text not null check (length(trim(descricao)) > 0),
  cid10 text references public.cid10 (codigo),
  confirmada boolean not null default false,
  criado_em timestamptz not null default now(),
  check (not confirmada or cid10 is not null)
);
create index dlp_declaracao_idx on public.dlp (declaracao_id);
create index dlp_cid10_idx on public.dlp (cid10);

create table public.entrevista (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  entrevistador_id uuid not null references public.usuario (id),
  canal public.canal_entrevista not null,
  data_agendada timestamptz not null,
  inicio timestamptz,
  fim timestamptz,
  link_reuniao text,
  gravacao_path text,
  detalhamento text,
  cancelada boolean not null default false,
  criado_em timestamptz not null default now(),
  check (fim is null or (inicio is not null and fim >= inicio)),
  -- RN17: entrevista realizada (com fim) exige gravação
  check (fim is null or gravacao_path is not null)
);
create index entrevista_beneficiario_idx on public.entrevista (beneficiario_id);
create index entrevista_entrevistador_data_idx on public.entrevista (entrevistador_id, data_agendada);

create table public.tentativa_contato (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  canal text not null check (canal in ('whatsapp', 'telefone', 'email', 'sms')),
  data_hora timestamptz not null default now(),
  resultado text not null check (resultado in ('sucesso', 'sem_resposta', 'numero_invalido', 'recusou', 'outro')),
  motivo text,
  autor_id uuid not null references public.usuario (id)
);
create index tentativa_contato_beneficiario_idx on public.tentativa_contato (beneficiario_id, data_hora);
create index tentativa_contato_autor_idx on public.tentativa_contato (autor_id);

-- RN08: dispensa exige motivo da lista configurada
create table public.dispensa (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  motivo_id uuid not null references public.motivo_dispensa (id),
  observacao text,
  autor_id uuid not null references public.usuario (id),
  data_hora timestamptz not null default now()
);
create index dispensa_beneficiario_idx on public.dispensa (beneficiario_id);
create index dispensa_motivo_idx on public.dispensa (motivo_id);
create index dispensa_autor_idx on public.dispensa (autor_id);

create table public.termo_cpt (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  modelo_id uuid not null references public.modelo_termo_cpt (id),
  declaracao_id uuid not null references public.declaracao (id),
  pdf_path text,
  bloqueado boolean not null default false,
  criado_em timestamptz not null default now()
);
create index termo_cpt_beneficiario_idx on public.termo_cpt (beneficiario_id);
create index termo_cpt_declaracao_idx on public.termo_cpt (declaracao_id);
create index termo_cpt_modelo_idx on public.termo_cpt (modelo_id);

create table public.assinatura (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  declaracao_id uuid not null references public.declaracao (id),
  termo_cpt_id uuid references public.termo_cpt (id),
  -- lista dos documentos enviados (paths dos PDFs)
  documentos jsonb not null default '[]'::jsonb,
  email_usado text not null,
  troca_email boolean not null default false,
  observacao_troca text,
  trocado_por uuid references public.usuario (id),
  status public.status_assinatura not null default 'enviada',
  -- guardamos só o hash do token; o token em claro vai apenas no e-mail
  token_hash text not null unique,
  expira_em timestamptz not null,
  enviado_por uuid not null references public.usuario (id),
  enviado_em timestamptz not null default now(),
  ip inet,
  data_hora timestamptz,
  geolocalizacao jsonb,
  dispositivo text,
  codigo_confirmado boolean not null default false,
  pdf_assinado_path text,
  hash text,
  check (not troca_email or (observacao_troca is not null and trocado_por is not null)),
  check (status <> 'assinada' or (data_hora is not null and codigo_confirmado and hash is not null))
);
create index assinatura_beneficiario_idx on public.assinatura (beneficiario_id);
create index assinatura_declaracao_idx on public.assinatura (declaracao_id);
create index assinatura_termo_idx on public.assinatura (termo_cpt_id);
create index assinatura_enviado_por_idx on public.assinatura (enviado_por);
create index assinatura_trocado_por_idx on public.assinatura (trocado_por);

-- RN15: histórico de status (base dos tempos médios). Justificativa é texto livre.
create table public.historico_status (
  id uuid primary key default gen_random_uuid(),
  beneficiario_id uuid not null references public.beneficiario (id) on delete restrict,
  status_anterior_id uuid references public.status (id),
  status_novo_id uuid not null references public.status (id),
  autor_id uuid references public.usuario (id),
  justificativa text,
  data_hora timestamptz not null default now()
);
create index historico_status_beneficiario_idx on public.historico_status (beneficiario_id, data_hora);
create index historico_status_novo_idx on public.historico_status (status_novo_id, data_hora);
create index historico_status_anterior_idx on public.historico_status (status_anterior_id);
create index historico_status_autor_idx on public.historico_status (autor_id);
