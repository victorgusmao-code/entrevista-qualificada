-- Seed de DESENVOLVIMENTO. Dados fictícios. Senha de todos os usuários: Senha@Dev2026

-- Usuários (um de cada perfil + segundo entrevistador em outra equipe) -------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('11111111-1111-1111-1111-111111111111'::uuid, 'entrevistador@exemplo.local', 'Ana Entrevistadora', 'entrevistador'::public.perfil, 'Equipe A'),
      ('22222222-2222-2222-2222-222222222222'::uuid, 'comercial@exemplo.local', 'Carlos Comercial', 'comercial'::public.perfil, null),
      ('33333333-3333-3333-3333-333333333333'::uuid, 'gestao@exemplo.local', 'Gabriela Gestão', 'gestao'::public.perfil, null),
      ('44444444-4444-4444-4444-444444444444'::uuid, 'admin@exemplo.local', 'Alberto Admin', 'admin'::public.perfil, null),
      ('55555555-5555-5555-5555-555555555555'::uuid, 'entrevistador2@exemplo.local', 'Bruno Entrevistador', 'entrevistador'::public.perfil, 'Equipe B')
    ) as t(id, email, nome, perfil, equipe)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated', r.email,
      extensions.crypt('Senha@Dev2026', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', r.nome), now(), now(),
      '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), r.id, r.id::text,
      jsonb_build_object('sub', r.id::text, 'email', r.email, 'email_verified', true),
      'email', now(), now(), now());
    insert into public.usuario (id, nome, email, perfil, equipe) values (r.id, r.nome, r.email, r.perfil, r.equipe);
  end loop;
end;
$$;

-- Operadora, modelos e roteiro --------------------------------------------
insert into public.operadora (id, nome) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Operadora Exemplo');

insert into public.modelo_declaracao (id, operadora_id, versao, perguntas) values (
  'aaaaaaaa-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000001', 1,
  '[
    {"id": "p1", "texto": "Possui ou já teve doença do coração ou da circulação (hipertensão, infarto, arritmia)?", "tipo": "sim_nao"},
    {"id": "p2", "texto": "Possui ou já teve diabetes ou outra doença endócrina?", "tipo": "sim_nao"},
    {"id": "p3", "texto": "Possui ou já teve câncer ou tumor de qualquer natureza?", "tipo": "sim_nao"},
    {"id": "p4", "texto": "Possui ou já teve doença do aparelho respiratório (asma, bronquite, DPOC)?", "tipo": "sim_nao"},
    {"id": "p5", "texto": "Possui ou já teve doença da coluna, ossos ou articulações?", "tipo": "sim_nao"},
    {"id": "p6", "texto": "Já realizou ou tem indicação de cirurgia?", "tipo": "sim_nao"},
    {"id": "p7", "texto": "Faz uso contínuo de algum medicamento? Qual?", "tipo": "texto"},
    {"id": "p8", "texto": "Peso (kg)", "tipo": "numero"},
    {"id": "p9", "texto": "Altura (cm)", "tipo": "numero"}
  ]'::jsonb
);

insert into public.modelo_termo_cpt (id, operadora_id, versao, texto) values (
  'aaaaaaaa-0000-0000-0000-000000000021', 'aaaaaaaa-0000-0000-0000-000000000001', 1,
  E'TERMO DE COBERTURA PARCIAL TEMPORÁRIA (CPT)\n\nEu, {{nome}}, CPF {{cpf}}, beneficiário(a) da proposta {{proposta}} junto à {{operadora}}, declaro ciência de que, em razão das doenças ou lesões preexistentes abaixo relacionadas, ficará suspensa, pelo prazo de até 24 meses contados do início da vigência, a cobertura de eventos cirúrgicos, leitos de alta tecnologia e procedimentos de alta complexidade relacionados exclusivamente a elas:\n\n{{lista_dlp}}\n\n(Texto provisório de exemplo. O modelo oficial de cada operadora será cadastrado pela Gestão.)'
);

insert into public.roteiro (operadora_id, versao, itens) values (
  'aaaaaaaa-0000-0000-0000-000000000001', 1,
  '[
    "Apresentar-se e confirmar nome completo e data de nascimento do beneficiário",
    "Informar que a entrevista está sendo gravada e obter concordância",
    "Explicar o objetivo da entrevista qualificada",
    "Repassar cada pergunta da declaração de saúde",
    "Aprofundar respostas positivas: diagnóstico, data, tratamento, médico assistente",
    "Perguntar sobre medicamentos de uso contínuo, internações e cirurgias",
    "Confirmar o e-mail para envio dos documentos de assinatura",
    "Encerrar explicando os próximos passos"
  ]'::jsonb
);

-- Status (seção 5 da especificação) -----------------------------------------
insert into public.status (codigo, nome, ordem, final, conclusao_com_cpt) values
  ('aguardando_contato', 'Aguardando contato', 10, false, null),
  ('sem_contato', 'Sem contato', 20, false, null),
  ('agendada', 'Agendada', 30, false, null),
  ('reagendada_ausente', 'Reagendada ou ausente', 40, false, null),
  ('em_retificacao', 'Em retificação', 50, false, null),
  ('aguardando_assinatura', 'Aguardando assinatura', 60, false, null),
  ('dispensada', 'Dispensada', 70, true, null),
  ('concluida_sem_cpt', 'Concluída sem CPT', 80, true, false),
  ('concluida_com_cpt', 'Concluída com CPT', 90, true, true),
  ('concluida_inelegivel', 'Concluída: ausência de elegibilidade', 100, true, null);

insert into public.transicao_status (status_origem_id, status_destino_id)
select o.id, d.id
from (values
  ('aguardando_contato', 'sem_contato'),
  ('aguardando_contato', 'agendada'),
  ('aguardando_contato', 'dispensada'),
  ('aguardando_contato', 'concluida_inelegivel'),
  ('sem_contato', 'agendada'),
  ('sem_contato', 'dispensada'),
  ('sem_contato', 'concluida_inelegivel'),
  ('agendada', 'reagendada_ausente'),
  ('agendada', 'em_retificacao'),
  ('reagendada_ausente', 'agendada'),
  ('reagendada_ausente', 'sem_contato'),
  ('reagendada_ausente', 'concluida_inelegivel'),
  ('em_retificacao', 'aguardando_assinatura'),
  ('aguardando_assinatura', 'em_retificacao'),
  ('aguardando_assinatura', 'concluida_sem_cpt'),
  ('aguardando_assinatura', 'concluida_com_cpt')
) as t(origem, destino)
join public.status o on o.codigo = t.origem
join public.status d on d.codigo = t.destino;

-- Motivos de dispensa provisórios -------------------------------------------
insert into public.motivo_dispensa (nome) values
  ('Declaração de saúde sem respostas positivas'),
  ('Portabilidade de carências'),
  ('Regra específica da operadora'),
  ('Beneficiário menor de idade sem DS positiva'),
  ('Outro (detalhar na observação)');

-- Regra de triagem de exemplo -----------------------------------------------
insert into public.regra_triagem (operadora_id, descricao, condicao) values
  (null, 'Alguma resposta "sim" na declaração original', '{"tipo": "alguma_resposta", "valor": "sim"}'),
  (null, 'IMC maior ou igual a 35', '{"tipo": "imc_minimo", "valor": 35, "peso": "p8", "altura": "p9"}'),
  (null, 'Idade maior ou igual a 59 anos', '{"tipo": "idade_minima", "valor": 59}');

-- Parâmetros provisórios -----------------------------------------------------
insert into public.parametro (chave, valor, descricao) values
  ('dias_pendencia_parada', '5', 'Dias no mesmo status para destacar a pendência como parada'),
  ('validade_link_assinatura_horas', '72', 'Validade do link de assinatura, em horas'),
  ('minutos_inatividade_sessao', '30', 'Minutos sem atividade até a sessão expirar'),
  ('tentativas_login_bloqueio', '5', 'Tentativas erradas seguidas para bloquear o login'),
  ('minutos_bloqueio_login', '15', 'Minutos de bloqueio após exceder as tentativas'),
  ('retencao_gravacoes_meses', 'null', 'Prazo de retenção das gravações (a definir pelo jurídico/DPO)'),
  ('retencao_documentos_meses', 'null', 'Prazo de retenção dos documentos (a definir pelo jurídico/DPO)');

-- Amostra CID-10 (formato DATASUS, sem ponto). Carga completa: scripts/carregar-cid10.ts
insert into public.cid10 (codigo, descricao) values
  ('E10', 'Diabetes mellitus insulino-dependente'),
  ('E109', 'Diabetes mellitus insulino-dependente - sem complicações'),
  ('E11', 'Diabetes mellitus não-insulino-dependente'),
  ('E119', 'Diabetes mellitus não-insulino-dependente - sem complicações'),
  ('E66', 'Obesidade'),
  ('E669', 'Obesidade não especificada'),
  ('E78', 'Distúrbios do metabolismo de lipoproteínas e outras lipidemias'),
  ('E780', 'Hipercolesterolemia pura'),
  ('E03', 'Outros hipotireoidismos'),
  ('E039', 'Hipotireoidismo não especificado'),
  ('I10', 'Hipertensão essencial (primária)'),
  ('I20', 'Angina pectoris'),
  ('I21', 'Infarto agudo do miocárdio'),
  ('I25', 'Doença isquêmica crônica do coração'),
  ('I48', 'Flutter e fibrilação atrial'),
  ('I50', 'Insuficiência cardíaca'),
  ('I64', 'Acidente vascular cerebral, não especificado como hemorrágico ou isquêmico'),
  ('I83', 'Varizes dos membros inferiores'),
  ('J44', 'Outras doenças pulmonares obstrutivas crônicas'),
  ('J45', 'Asma'),
  ('J459', 'Asma não especificada'),
  ('J30', 'Rinite alérgica e vasomotora'),
  ('J32', 'Sinusite crônica'),
  ('J34', 'Outros transtornos do nariz e dos seios paranasais'),
  ('J342', 'Desvio do septo nasal'),
  ('C50', 'Neoplasia maligna da mama'),
  ('C61', 'Neoplasia maligna da próstata'),
  ('C18', 'Neoplasia maligna do cólon'),
  ('C34', 'Neoplasia maligna dos brônquios e dos pulmões'),
  ('D25', 'Leiomioma do útero'),
  ('N20', 'Calculose do rim e do ureter'),
  ('N40', 'Hiperplasia da próstata'),
  ('N18', 'Insuficiência renal crônica'),
  ('K40', 'Hérnia inguinal'),
  ('K42', 'Hérnia umbilical'),
  ('K80', 'Colelitíase'),
  ('K21', 'Doença de refluxo gastroesofágico'),
  ('K29', 'Gastrite e duodenite'),
  ('M51', 'Outros transtornos de discos intervertebrais'),
  ('M54', 'Dorsalgia'),
  ('M545', 'Dor lombar baixa'),
  ('M17', 'Gonartrose (artrose do joelho)'),
  ('M16', 'Coxartrose (artrose da articulação do quadril)'),
  ('M23', 'Transtornos internos dos joelhos'),
  ('M75', 'Lesões do ombro'),
  ('M65', 'Sinovite e tenossinovite'),
  ('G40', 'Epilepsia'),
  ('G43', 'Enxaqueca'),
  ('G35', 'Esclerose múltipla'),
  ('G20', 'Doença de Parkinson'),
  ('G30', 'Doença de Alzheimer'),
  ('F32', 'Episódios depressivos'),
  ('F41', 'Outros transtornos ansiosos'),
  ('F31', 'Transtorno afetivo bipolar'),
  ('F84', 'Transtornos globais do desenvolvimento'),
  ('F840', 'Autismo infantil'),
  ('F90', 'Transtornos hipercinéticos'),
  ('H25', 'Catarata senil'),
  ('H40', 'Glaucoma'),
  ('H52', 'Transtornos da refração e da acomodação'),
  ('H521', 'Miopia'),
  ('H66', 'Otite média supurativa e as não especificadas'),
  ('L40', 'Psoríase'),
  ('B20', 'Doença pelo vírus da imunodeficiência humana (HIV), resultando em doenças infecciosas e parasitárias'),
  ('B18', 'Hepatite viral crônica'),
  ('O80', 'Parto único espontâneo'),
  ('N80', 'Endometriose'),
  ('N83', 'Transtornos não-inflamatórios do ovário, da trompa de Falópio e do ligamento largo'),
  ('Q21', 'Malformações congênitas dos septos cardíacos'),
  ('S83', 'Luxação, entorse e distensão das articulações e dos ligamentos do joelho'),
  ('Z95', 'Presença de implantes e enxertos cardíacos e vasculares');

-- Propostas fictícias --------------------------------------------------------
insert into public.proposta (id, numero_planium, operadora_id, vigencia, vendedor, corretora, origem, criado_por) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'PLN-000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2027-01-01', 'Vendedor Exemplo', 'Corretora Exemplo', 'manual', '11111111-1111-1111-1111-111111111111'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'PLN-000002', 'aaaaaaaa-0000-0000-0000-000000000001', '2027-01-01', 'Vendedora Teste', 'Corretora Teste', 'manual', '33333333-3333-3333-3333-333333333333');

-- Proposta 1: titular atribuída à Ana (Equipe A) e dependente sem entrevistador
-- Proposta 2: titular atribuído ao Bruno (Equipe B)
insert into public.beneficiario (id, proposta_id, tipo, nome, cpf, data_nascimento, email, telefone, entrevistador_id, status_id) values
  ('cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'titular', 'Maria da Silva (fictícia)', '52601815906', '1975-03-14', 'maria.ficticia@exemplo.local', '11999990001', '11111111-1111-1111-1111-111111111111', public.status_por_codigo('aguardando_contato')),
  ('cccccccc-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000001', 'dependente', 'João da Silva (fictício)', '08301661305', '2010-07-02', null, null, null, public.status_por_codigo('aguardando_contato')),
  ('cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'titular', 'Pedro Souza (fictício)', '18609139034', '1960-11-30', 'pedro.ficticio@exemplo.local', '21988880002', '55555555-5555-5555-5555-555555555555', public.status_por_codigo('aguardando_contato'));

-- Declarações originais (versão 1)
insert into public.declaracao (id, beneficiario_id, modelo_id, numero_versao, origem, respostas, criado_por) values
  ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000011', 1, 'original',
    '{"p1":"nao","p2":"nao","p3":"nao","p4":"nao","p5":"nao","p6":"nao","p7":"","p8":"82","p9":"165"}', '11111111-1111-1111-1111-111111111111'),
  ('dddddddd-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000011', 1, 'original',
    '{"p1":"nao","p2":"nao","p3":"nao","p4":"sim","p5":"nao","p6":"nao","p7":"bombinha","p8":"45","p9":"158"}', '11111111-1111-1111-1111-111111111111'),
  ('dddddddd-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000011', 1, 'original',
    '{"p1":"sim","p2":"sim","p3":"nao","p4":"nao","p5":"nao","p6":"nao","p7":"losartana, metformina","p8":"95","p9":"172"}', '55555555-5555-5555-5555-555555555555');

-- DLP declarada na original do Pedro
insert into public.dlp (declaracao_id, descricao, cid10, confirmada) values
  ('dddddddd-0000-0000-0000-000000000003', 'Hipertensão arterial', 'I10', true),
  ('dddddddd-0000-0000-0000-000000000003', 'Diabetes tipo 2', 'E11', true);

-- Tentativa de contato e entrevista agendada (para testes de leitura)
insert into public.tentativa_contato (beneficiario_id, canal, resultado, motivo, autor_id) values
  ('cccccccc-0000-0000-0000-000000000003', 'whatsapp', 'sem_resposta', 'Mensagem não respondida', '55555555-5555-5555-5555-555555555555');

insert into public.entrevista (beneficiario_id, entrevistador_id, canal, data_agendada, link_reuniao, detalhamento) values
  ('cccccccc-0000-0000-0000-000000000003', '55555555-5555-5555-5555-555555555555', 'video', now() + interval '1 day', 'https://meet.google.com/exemplo', 'Detalhamento fictício com informação de saúde');
