-- Buckets privados. Caminho dos arquivos: <beneficiario_id>/<arquivo>
-- Download sempre por URL assinada de poucos minutos, gerada no servidor com registro em auditoria.
insert into storage.buckets (id, name, public, file_size_limit)
values
  ('gravacoes', 'gravacoes', false, 2147483648),
  ('documentos', 'documentos', false, 52428800)
on conflict (id) do nothing;

create or replace function public.beneficiario_do_caminho(caminho text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(caminho, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

create policy saude_objetos_select on storage.objects for select to authenticated
  using (
    bucket_id in ('gravacoes', 'documentos')
    and public.pode_ver_saude(public.beneficiario_do_caminho(name))
  );

create policy saude_objetos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id in ('gravacoes', 'documentos')
    and public.pode_ver_saude(public.beneficiario_do_caminho(name))
  );
-- Sem update/delete pelo cliente: arquivos são imutáveis; descarte só pela rotina de retenção.
