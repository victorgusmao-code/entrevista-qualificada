-- Row Level Security em TODAS as tabelas. Nenhuma tabela sem política.
-- O papel anon (visitante sem login) não acessa nenhuma tabela: a página pública de
-- assinatura fala com o servidor, que valida o token e usa a service_role.

do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end;
$$;

revoke execute on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- Atalhos (avaliados uma vez por consulta com "(select ...)")
-- E = entrevistador, C = comercial, G = gestao, A = admin

-- usuario ---------------------------------------------------------
create policy usuario_select on public.usuario for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.tem_perfil('gestao', 'admin'))
    or ((select public.tem_perfil('entrevistador')) and ativo)
  );
create policy usuario_insert on public.usuario for insert to authenticated
  with check ((select public.tem_perfil('gestao', 'admin')));
create policy usuario_update on public.usuario for update to authenticated
  using ((select public.tem_perfil('gestao', 'admin')))
  with check ((select public.tem_perfil('gestao', 'admin')));

-- cadastros lidos pelo Comercial (operadora, status) -------------
create policy operadora_select on public.operadora for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao', 'comercial')));
create policy status_select on public.status for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao', 'comercial')));

-- cadastros de operação (E lê, G lê e grava) -----------------------
create policy transicao_status_select on public.transicao_status for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy motivo_dispensa_select on public.motivo_dispensa for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy modelo_declaracao_select on public.modelo_declaracao for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy modelo_termo_cpt_select on public.modelo_termo_cpt for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy roteiro_select on public.roteiro for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy regra_triagem_select on public.regra_triagem for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy parametro_select on public.parametro for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy cid10_select on public.cid10 for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));

do $$
declare
  t text;
begin
  foreach t in array array[
    'operadora', 'status', 'transicao_status', 'motivo_dispensa', 'modelo_declaracao',
    'modelo_termo_cpt', 'roteiro', 'regra_triagem', 'parametro'
  ] loop
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select public.tem_perfil(''gestao'')))',
      t || '_insert_gestao', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select public.tem_perfil(''gestao''))) with check ((select public.tem_perfil(''gestao'')))',
      t || '_update_gestao', t);
  end loop;
end;
$$;
-- Só transições podem ser removidas (as demais configurações são desativadas, não excluídas)
create policy transicao_status_delete_gestao on public.transicao_status for delete to authenticated
  using ((select public.tem_perfil('gestao')));

-- propostas e beneficiários (cadastro): E e G ----------------------
-- O Comercial NÃO lê estas tabelas diretamente; usa a view vw_andamento_comercial.
create policy lote_importacao_select on public.lote_importacao for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy lote_importacao_insert on public.lote_importacao for insert to authenticated
  with check ((select public.tem_perfil('entrevistador', 'gestao')) and autor_id = (select auth.uid()));
create policy lote_importacao_update on public.lote_importacao for update to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')) and autor_id = (select auth.uid()))
  with check (autor_id = (select auth.uid()));

create policy proposta_select on public.proposta for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy proposta_insert on public.proposta for insert to authenticated
  with check ((select public.tem_perfil('entrevistador', 'gestao')));
create policy proposta_update on public.proposta for update to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')))
  with check ((select public.tem_perfil('entrevistador', 'gestao')));

create policy beneficiario_select on public.beneficiario for select to authenticated
  using ((select public.tem_perfil('entrevistador', 'gestao')));
create policy beneficiario_insert on public.beneficiario for insert to authenticated
  with check ((select public.tem_perfil('entrevistador', 'gestao')));
-- Entrevistador só altera quem está no escopo dele (inclui "assumir" um sem entrevistador)
create policy beneficiario_update on public.beneficiario for update to authenticated
  using (public.pode_ver_saude(id))
  with check (
    (select public.tem_perfil('gestao'))
    or ((select public.tem_perfil('entrevistador')) and public.pode_ver_saude(id))
  );

-- dados de saúde: só E (escopo) e G --------------------------------
create policy declaracao_select on public.declaracao for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy declaracao_insert on public.declaracao for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id) and criado_por = (select auth.uid()));
create policy declaracao_update on public.declaracao for update to authenticated
  using (public.pode_ver_saude(beneficiario_id))
  with check (public.pode_ver_saude(beneficiario_id));

create policy alteracao_declaracao_select on public.alteracao_declaracao for select to authenticated
  using (public.pode_ver_saude_declaracao(declaracao_id));
create policy alteracao_declaracao_insert on public.alteracao_declaracao for insert to authenticated
  with check (public.pode_ver_saude_declaracao(declaracao_id) and autor_id = (select auth.uid()));

create policy dlp_select on public.dlp for select to authenticated
  using (public.pode_ver_saude_declaracao(declaracao_id));
create policy dlp_insert on public.dlp for insert to authenticated
  with check (public.pode_ver_saude_declaracao(declaracao_id));
create policy dlp_update on public.dlp for update to authenticated
  using (public.pode_ver_saude_declaracao(declaracao_id))
  with check (public.pode_ver_saude_declaracao(declaracao_id));
create policy dlp_delete on public.dlp for delete to authenticated
  using (public.pode_ver_saude_declaracao(declaracao_id));

create policy entrevista_select on public.entrevista for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy entrevista_insert on public.entrevista for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id));
create policy entrevista_update on public.entrevista for update to authenticated
  using (public.pode_ver_saude(beneficiario_id))
  with check (public.pode_ver_saude(beneficiario_id));

create policy tentativa_contato_select on public.tentativa_contato for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy tentativa_contato_insert on public.tentativa_contato for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id) and autor_id = (select auth.uid()));

create policy dispensa_select on public.dispensa for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy dispensa_insert on public.dispensa for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id) and autor_id = (select auth.uid()));

create policy termo_cpt_select on public.termo_cpt for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy termo_cpt_insert on public.termo_cpt for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id));
create policy termo_cpt_update on public.termo_cpt for update to authenticated
  using (public.pode_ver_saude(beneficiario_id))
  with check (public.pode_ver_saude(beneficiario_id));

-- Assinatura: criada e concluída pelo servidor; E/G leem e podem cancelar antes de assinar
create policy assinatura_select on public.assinatura for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
create policy assinatura_insert on public.assinatura for insert to authenticated
  with check (public.pode_ver_saude(beneficiario_id) and enviado_por = (select auth.uid()));
create policy assinatura_update on public.assinatura for update to authenticated
  using (public.pode_ver_saude(beneficiario_id))
  with check (public.pode_ver_saude(beneficiario_id) and status in ('enviada', 'cancelada', 'expirada'));

create policy historico_status_select on public.historico_status for select to authenticated
  using (public.pode_ver_saude(beneficiario_id));
-- historico_status só é gravado pelas funções de status (security definer): sem política de insert

-- apoio -----------------------------------------------------------
create policy notificacao_select on public.notificacao for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy notificacao_update on public.notificacao for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

create policy tentativa_login_select on public.tentativa_login for select to authenticated
  using ((select public.tem_perfil('gestao', 'admin')));

create policy descarte_registro_select on public.descarte_registro for select to authenticated
  using ((select public.tem_perfil('gestao')));

-- auditoria: inserção só pela função registrar_auditoria / triggers
create policy log_auditoria_select_gestao on public.log_auditoria for select to authenticated
  using ((select public.tem_perfil('gestao')));
create policy log_auditoria_select_admin on public.log_auditoria for select to authenticated
  using ((select public.tem_perfil('admin')) and entidade = 'usuario');

revoke insert, update, delete, truncate on public.log_auditoria from authenticated;
revoke update, delete, truncate on public.historico_status, public.alteracao_declaracao from authenticated;
revoke truncate on all tables in schema public from authenticated;
