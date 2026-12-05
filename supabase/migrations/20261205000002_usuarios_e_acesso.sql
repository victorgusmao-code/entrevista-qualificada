-- Usuários do sistema (login individual via Supabase Auth)
create table public.usuario (
  id uuid primary key references auth.users (id) on delete restrict,
  nome text not null check (length(trim(nome)) > 0),
  email text not null unique,
  perfil public.perfil not null,
  equipe text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index usuario_equipe_idx on public.usuario (equipe) where ativo;

create trigger usuario_atualizado_em
  before update on public.usuario
  for each row execute function public.tocar_atualizado_em();

-- Perfil do usuário logado (null se inativo ou sem cadastro)
create or replace function public.perfil_atual()
returns public.perfil
language sql
stable
security definer
set search_path = ''
as $$
  select u.perfil from public.usuario u where u.id = auth.uid() and u.ativo
$$;

create or replace function public.equipe_atual()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.equipe from public.usuario u where u.id = auth.uid() and u.ativo
$$;

create or replace function public.tem_perfil(variadic perfis public.perfil[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.perfil_atual() = any (perfis), false)
$$;

-- Gestão gerencia usuários, mas não cria/promove Admin nem altera o próprio perfil.
create or replace function public.proteger_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfil public.perfil := public.perfil_atual();
begin
  -- service_role (scripts, seed) não tem perfil e passa
  if auth.uid() is null then
    return new;
  end if;
  if v_perfil = 'gestao' then
    if new.perfil = 'admin' or (tg_op = 'UPDATE' and old.perfil = 'admin') then
      raise exception 'A Gestão não pode criar nem alterar usuários Administradores' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.id = auth.uid() and new.perfil is distinct from old.perfil then
    raise exception 'Não é permitido alterar o próprio perfil' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.id = auth.uid() and new.ativo = false then
    raise exception 'Não é permitido desativar o próprio usuário' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger usuario_proteger
  before insert or update on public.usuario
  for each row execute function public.proteger_usuario();
