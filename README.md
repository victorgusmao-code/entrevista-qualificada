# Sistema de Entrevista Qualificada

Sistema interno da administradora de benefícios para centralizar a entrevista qualificada dos beneficiários, a retificação da Declaração de Saúde, o Termo de CPT e a assinatura eletrônica do beneficiário.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind + componentes no padrão shadcn/ui, Supabase (Postgres, Auth, Storage) com Row Level Security como controle de acesso principal.

## Status

| Fase | Conteúdo | Situação |
|---|---|---|
| 1. Fundação | Modelo de dados, RLS, auditoria, seed, login e layout por perfil, testes de RLS | Concluída |
| 2. Entrada e fila | Cadastro manual, importação, fila, ficha, transições | Concluída |
| 3. Agenda e contato | Agenda, tentativas, dispensa, convites | Concluída |
| 4. Entrevista e retificação | Roteiro, gravação, retificação, DLP/CID, Termo de CPT | Concluída |
| 5. Assinatura | Página pública, código, evidências, PDF com hash, dossiê | Concluída |
| 6. Comercial, indicadores, configurações | Painel, dashboard, telas de configuração e usuários | Concluída |
| 7. Endurecimento | E2E completos, revisão de segurança, deploy | A fazer |

## Rodando localmente

Pré-requisitos: Node 22+, pnpm, Docker.

```bash
pnpm install
npx supabase start          # sobe Postgres, Auth e Storage locais e aplica migrations + seed
npx supabase status         # mostra URL e chaves
cp .env.example .env.local  # preencha NEXT_PUBLIC_SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY
pnpm dev                    # http://localhost:3000
```

Para recriar o banco do zero (migrations + seed): `pnpm db:reset`.

### Usuários de desenvolvimento (seed)

Senha de todos: `Senha@Dev2026` (apenas local).

| E-mail | Perfil | Equipe |
|---|---|---|
| entrevistador@exemplo.local | Entrevistador | Equipe A |
| entrevistador2@exemplo.local | Entrevistador | Equipe B |
| comercial@exemplo.local | Comercial | |
| gestao@exemplo.local | Gestão | |
| admin@exemplo.local | Administrador | |

O seed também cria uma operadora de exemplo, modelo de declaração, modelo de termo, roteiro, os 10 status e transições da especificação, motivos de dispensa, regras de triagem de exemplo, parâmetros provisórios, uma amostra do CID-10 e duas propostas fictícias.

### Tabela CID-10 completa

O seed traz só uma amostra. Para carregar a tabela oficial do DATASUS, baixe `CID10CSV.zip` em http://www2.datasus.gov.br/cid10/V2008/descrcsv.htm, descompacte e rode:

```bash
pnpm cid10:carregar <pasta-descompactada>
```

## Testes

```bash
pnpm test                                   # Vitest: RLS por perfil, regras do banco, regras puras
pnpm test:e2e                               # Playwright: login e layout por perfil (sobe o app com pnpm start após pnpm build)
CHROME_PATH=/usr/bin/google-chrome pnpm test:e2e   # se o Chromium do Playwright não puder ser baixado
```

Os testes de Vitest rodam contra o Supabase local (precisa de `npx supabase start` e `.env.local`).

## Segurança e acesso

- **RLS em todas as tabelas** (`supabase/migrations/*_rls.sql`), com `FORCE ROW LEVEL SECURITY`. O papel `anon` não acessa nenhuma tabela.
- **Separação por tabela**: tudo que é saúde ou texto livre (declaração, alterações, DLP, entrevista, tentativas, dispensa, termo, assinatura, histórico) fica em tabelas que só Entrevistador e Gestão leem. `proposta` e `beneficiario` têm apenas dados cadastrais e de andamento.
- **Escopo do Entrevistador**: dados de saúde dos beneficiários atribuídos a ele, à equipe dele, ou ainda sem entrevistador (função `pode_ver_saude`). Gestão vê todos.
- **Comercial** vê o andamento só pela view `vw_andamento_comercial` (CPF mascarado, motivo de pendência como categoria, se concluiu com CPT). **Admin** só gerencia usuários.
- **Regras garantidas no banco**: declaração original (versão 1) imutável (RN03), versões sequenciais e alterações só por INSERT (RN04), DLP confirmada exige CID-10 válido (RN06), termo só com DLP confirmada (RN07), bloqueio após assinatura (RN16), status só muda pela função `mudar_status` validando `transicao_status` e com histórico (RN15), reabertura de status final só pela Gestão com justificativa.
- **Auditoria**: `log_auditoria` aceita apenas INSERT (trigger bloqueia UPDATE, DELETE e TRUNCATE inclusive para a service_role). Escritas nas tabelas sensíveis são registradas automaticamente, sem copiar o conteúdo de saúde. Visualizações e downloads são registrados pela aplicação com `registrar_auditoria()`.
- **Storage**: buckets privados `gravacoes` e `documentos`, caminho `<beneficiario_id>/<arquivo>`, leitura só para quem pode ver a saúde do beneficiário, download por URL assinada (Fase 4/5).
- **Login**: e-mail e senha individuais, cadastro público desativado, senha forte (10+ caracteres com maiúscula, minúscula e número), bloqueio após tentativas erradas, expiração por inatividade e 2FA TOTP habilitado no Auth. Prazos e limites ficam na tabela `parametro`.

## Importação de planilha

Tela **Importação** (Entrevistador e Gestão). Aceita `.xlsx` e `.csv` (separador `;` ou `,`, UTF-8 ou Latin-1), até 5 MB e 5.000 linhas. Há uma planilha modelo para baixar na própria tela.

- Uma linha por beneficiário; linhas com o mesmo `numero_proposta` formam uma proposta.
- Colunas reconhecidas e seus apelidos ficam em `src/lib/importacao/mapeamento.ts` (layout provisório: quando o relatório da Planium for definido, basta acrescentar os nomes das colunas dele ali).
- Respostas da declaração original: uma coluna por pergunta, `decl_<id da pergunta>` (ex.: `decl_p1`). Sim/Não aceitam `Sim`, `S`, `X`, `Não`, `N`.
- A prévia mostra os erros por linha. Linhas válidas são importadas mesmo que outras tenham erro, tudo numa transação (`registrar_propostas`). Proposta existente não é duplicada: só o beneficiário novo é acrescentado; quem já está cadastrado é ignorado.
- Cada importação gera um lote com autor, data e quantidades.

Leitura de planilha: usamos `exceljs` (xlsx) e `papaparse` (csv) em vez do SheetJS: a versão do SheetJS publicada no npm (0.18.5) tem vulnerabilidades conhecidas ao ler arquivos, e as versões corrigidas só são distribuídas pelo CDN do próprio SheetJS. A leitura fica isolada em `src/lib/importacao/ler.ts`, então a troca é simples se preferirem o SheetJS.

## Fila, ficha e status

- **Fila**: filtros por vigência, operadora, status, entrevistador, prazo (parados além de `dias_pendencia_parada`) e triagem, busca por nome, CPF ou proposta, 50 por página, ação **Assumir**.
- **Triagem**: regras ativas em `regra_triagem` (alguma resposta "sim", IMC mínimo, idade mínima) marcam `sugere_entrevista` ao cadastrar o beneficiário e ao registrar a declaração original. A ficha mostra quais regras foram atendidas.
- **Ficha**: dados cadastrais, outros beneficiários da proposta, entrevistador (Gestão reatribui), mudança de status, declaração original (digitar ou anexar PDF, aberto por URL assinada de 2 minutos com auditoria), tentativas, entrevistas, termo/assinatura e histórico.
- **Status**: só muda pela função `mudar_status`, que valida a transição e exige o registro que justifica a mudança (tentativa sem sucesso para "Sem contato", agendamento para "Agendada", dispensa para "Dispensada", entrevista com gravação para "Em retificação", envio para "Aguardando assinatura", assinatura para as conclusões, justificativa para "Ausência de elegibilidade" e "Reagendada ou ausente"). Abrir a ficha registra a visualização no log de auditoria.

## Agenda, contato e dispensa

- **Agenda** (`/agenda`): visão diária e semanal, minha agenda, da equipe (Gestão: todos) ou de um colega; criar, remarcar, cancelar e reenviar convite. Horários sempre em São Paulo.
- **Ficha**: registrar tentativa de contato, agendar, remarcar, marcar ausência ou cancelamento e dispensar com motivo.
- Regras no banco (funções `agendar_entrevista`, `remarcar_entrevista`, `cancelar_entrevista`, `registrar_tentativa`, `registrar_dispensa`), cada uma numa transação junto com a mudança de status:
  - tentativa sem sucesso leva a "Sem contato";
  - agendar exige data futura, link `https://` para vídeo, um só agendamento ativo e sem conflito com outra entrevista do entrevistador (parâmetro `duracao_entrevista_minutos`); atribui o entrevistador se ninguém tiver; só a Gestão agenda para outra pessoa;
  - falta, pedido de nova data ou cancelamento levam a "Reagendada ou ausente" com o motivo no histórico;
  - dispensa só com motivo ativo da lista e só onde a transição existe.
- **Convites** (`src/lib/convites.ts`): WhatsApp com data, hora e link (ou aviso de ligação) e, para vídeo, e-mail com o link da reunião. Dependente sem contato recebe pelo contato do titular. Os textos avisam que haverá gravação e não levam dado de saúde nem status. Cada envio é registrado no log de auditoria.
- **Notificações**: entrevistas do dia do usuário e alertas (assinatura concluída virá na Fase 5).

## Entrevista, retificação e Termo de CPT

- **Tela da entrevista** (`/beneficiarios/<id>/entrevista`, também pelo botão da ficha): roteiro da operadora ao lado da declaração, botão do Google Meet, "Iniciar entrevista", envio da gravação e detalhamento, "Concluir entrevista".
- **Gravação**: vai direto do navegador para o bucket privado `gravacoes` (vídeo ou áudio, até 2 GB, sem sobrescrever). A conclusão (`concluir_entrevista`) exige o arquivo no Storage, no caminho do próprio beneficiário (RN17), e leva a "Em retificação". Ouvir/assistir abre por URL assinada de 5 minutos, com registro no log.
- **Retificação** (`salvar_retificacao`): cada salvamento cria uma versão nova e completa da declaração; a original e as versões anteriores nunca mudam. Cada item alterado exige motivo e aceita o minuto da gravação (mm:ss); autor e data ficam registrados. Funciona com a entrevista iniciada, em retificação e aguardando assinatura; neste último caso cancela o link enviado e volta para "Em retificação" (RN05).
- **Comparativo** original × versão atual, com destaque nos itens alterados, e histórico de todas as alterações.
- **DLP**: busca de CID-10 por código ou nome (`/api/cid10`, sem acento). DLP com CID entra confirmada; sem CID fica a confirmar e não gera termo.
- **Termo de CPT**: gerado no servidor em PDF (`@react-pdf/renderer`) a partir do modelo ativo da operadora, com as variáveis `{{nome}}`, `{{cpf}}`, `{{proposta}}`, `{{operadora}}` e `{{lista_dlp}}` (`src/lib/termo/montar.ts`). Um termo por versão, sempre sobre a mais recente e só com DLP confirmada (`registrar_termo_cpt`). O PDF fica em `documentos/<beneficiario_id>/`.
- **Produção**: para arquivos grandes, trocar o envio simples pelo envio resumível (TUS) do Supabase Storage; o caminho e as regras de acesso continuam os mesmos.

## Assinatura eletrônica e dossiê

- **Envio** (tela da entrevista, card "Assinatura do beneficiário"): prévia da declaração que será assinada (só a versão final, sem comparativo) e do Termo de CPT, e-mail de destino (o da proposta ou, para dependente sem e-mail, o do titular). Trocar o e-mail exige observação sobre a formalização do titular e registra quem trocou e quando (RN12). Bloqueios: DLP a confirmar, termo não gerado quando há DLP confirmada, versão que não é a mais recente.
- O envio (`enviar_para_assinatura`) gera o PDF da declaração, um token de uso único (só o hash SHA-256 vai para o banco), validade pelo parâmetro `validade_link_assinatura_horas`, cancela o link anterior e muda para "Aguardando assinatura". O e-mail sai pelo adapter, só com o link (RN09).
- **Página pública** `/assinar/<token>` (sem login, pensada para celular): envia o código de 6 dígitos por SMS (adapter), confere o código (validade, tentativas e quantidade de envios configuráveis), mostra a declaração e o termo e colhe o aceite. Link vencido, cancelado, usado ou inválido mostra só "Link indisponível", sem status.
- **Evidências**: IP, data e hora, navegador e dispositivo, geolocalização (se o beneficiário permitir), celular do código e hora da confirmação. O PDF assinado junta os documentos e uma página de evidências com o SHA-256 de cada original; o SHA-256 do arquivo final fica no banco.
- **Conclusão** (`assinatura_concluir`, só o servidor): bloqueia declaração, termo e evidências (RN16), muda para "Concluída com CPT" ou "Concluída sem CPT", grava no histórico e no log e cria o alerta para o entrevistador (RN13).
- **Dossiê** (`/beneficiarios/<id>/dossie`, Entrevistador e Gestão): cadastro, registro da entrevista, original × versão final, histórico de alterações, histórico de status, dados da assinatura, mais o PDF original anexado e os documentos assinados com a página de evidências. Todo download fica no log.
- Para trocar pela Clicksign/ZapSign/D4Sign, implemente `AdapterAssinatura` em `src/lib/adapters`.

## Comercial, indicadores, configurações e usuários

- **Painel comercial** (`/comercial`, perfis Comercial e Gestão): lê só a view `vw_andamento_comercial` (CPF mascarado, status, se houve CPT, datas), nunca dado de saúde. Filtros por operadora, status, vigência, corretor e busca por nome ou proposta, com paginação. **Exportar CSV** (`/comercial/exportar`) gera o arquivo com os mesmos filtros, em UTF-8 com BOM e ";" (abre direto no Excel), protegido contra injeção de fórmula, e registra a exportação no log.
- **Indicadores** (`/indicadores`, só Gestão): volumes, taxas (conclusão, CPT, dispensa, ausência), tempos médios entre etapas, dispensas por motivo, CIDs mais frequentes, parados por status acima do limite de dias e desempenho por entrevistador. Filtros de vigência, operadora e entrevistador. Tudo vem da função `indicadores`, que recusa quem não é Gestão.
- **Configurações** (`/configuracoes`, só Gestão):
  - Operadoras: cadastro e, por operadora, editores da declaração de saúde, do modelo do Termo de CPT (com as variáveis) e do roteiro. Publicar cria uma nova versão e desativa a anterior; beneficiários já em andamento seguem com a versão que usaram.
  - Status: nomes, cores, prazos e a matriz de transições permitidas. Código, status final e "conclusão com CPT" não mudam, e status não se apaga.
  - Motivos de dispensa, regras de triagem (com recálculo da triagem de quem ainda não foi entrevistado) e parâmetros do sistema.
- **Usuários** (`/usuarios`, só Gestão): criar (o sistema gera uma senha temporária que aparece uma vez), editar perfil e equipe, ativar e desativar. Desativar bloqueia o login na hora e mantém o histórico. As alterações recentes aparecem na própria tela, a partir do log.
- "Sair" e a expiração por inatividade encerram só a sessão daquele navegador.

## Integrações

WhatsApp, e-mail, SMS, assinatura e agenda ficam atrás de interfaces em `src/lib/adapters`. Em desenvolvimento as implementações `fake` só escrevem no console. Os textos-modelo não levam dado de saúde nem status (RN09) e avisam que a entrevista será gravada.

## Variáveis de ambiente

Veja `.env.example`. A `SUPABASE_SERVICE_ROLE_KEY` é usada só no servidor e nunca deve ir para o navegador nem para o repositório.

## Pontos em aberto (valores provisórios)

Colunas do relatório da Planium, modelos reais de declaração/termo/roteiro por operadora, lista final de status e motivos, regras de triagem, provedores de WhatsApp/e-mail/SMS/assinatura, prazo de retenção (parâmetros `retencao_*`) e hospedagem definitiva (projeto Supabase em sa-east-1).
