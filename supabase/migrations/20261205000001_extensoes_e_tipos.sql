-- Extensões e tipos básicos
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- unaccent imutável para uso em índices de busca (CID-10, nomes)
create or replace function public.f_unaccent(texto text)
returns text
language sql
immutable
parallel safe
strict
set search_path = ''
as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, texto)
$$;

create type public.perfil as enum ('entrevistador', 'comercial', 'gestao', 'admin');
create type public.tipo_beneficiario as enum ('titular', 'dependente');
create type public.origem_proposta as enum ('importacao', 'manual');
create type public.origem_declaracao as enum ('original', 'retificacao');
create type public.canal_entrevista as enum ('video', 'ligacao');
create type public.status_assinatura as enum ('enviada', 'codigo_confirmado', 'assinada', 'cancelada', 'expirada');

-- Validação de CPF (dígitos verificadores), usada em constraint
create or replace function public.cpf_valido(cpf text)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  d int[];
  soma int;
  resto int;
  i int;
begin
  if cpf is null or cpf !~ '^[0-9]{11}$' then
    return false;
  end if;
  if cpf ~ '^(\d)\1{10}$' then
    return false;
  end if;
  d := array(select substr(cpf, n, 1)::int from generate_series(1, 11) n);
  soma := 0;
  for i in 1..9 loop
    soma := soma + d[i] * (11 - i);
  end loop;
  resto := (soma * 10) % 11;
  if resto = 10 then resto := 0; end if;
  if resto <> d[10] then return false; end if;
  soma := 0;
  for i in 1..10 loop
    soma := soma + d[i] * (12 - i);
  end loop;
  resto := (soma * 10) % 11;
  if resto = 10 then resto := 0; end if;
  return resto = d[11];
end;
$$;

-- Função padrão para manter atualizado_em
create or replace function public.tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;
