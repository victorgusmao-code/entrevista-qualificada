create table public.notificacao (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.usuario (id),
  tipo text not null check (tipo in ('assinatura_concluida', 'agendamento_do_dia', 'outro')),
  beneficiario_id uuid references public.beneficiario (id),
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);
create index notificacao_usuario_idx on public.notificacao (usuario_id, lida, criado_em desc);
create index notificacao_beneficiario_idx on public.notificacao (beneficiario_id);

-- Controle de bloqueio de login por tentativas erradas (só o servidor grava)
create table public.tentativa_login (
  id bigint generated always as identity primary key,
  email text not null,
  sucesso boolean not null,
  ip inet,
  data_hora timestamptz not null default now()
);
create index tentativa_login_email_idx on public.tentativa_login (lower(email), data_hora desc);

-- Registro do que a rotina de retenção apagou
create table public.descarte_registro (
  id bigint generated always as identity primary key,
  entidade text not null,
  registro_id text not null,
  caminho text,
  motivo text not null,
  data_hora timestamptz not null default now()
);
