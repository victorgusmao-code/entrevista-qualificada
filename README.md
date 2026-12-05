# Sistema de Entrevista Qualificada

Sistema interno da administradora de benefícios para centralizar a entrevista qualificada dos beneficiários, a retificação da Declaração de Saúde, o Termo de CPT e a assinatura eletrônica do beneficiário.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind + componentes no padrão shadcn/ui, Supabase (Postgres, Auth, Storage) com Row Level Security como controle de acesso principal.

## Status

| Fase | Conteúdo | Situação |
|---|---|---|
| 1. Fundação | Modelo de dados, RLS, auditoria, seed, login e layout por perfil, testes de RLS | Concluída |
| 2. Entrada e fila | Cadastro manual, importação, fila, ficha, transições | A fazer |
| 3. Agenda e contato | Agenda, tentativas, dispensa, convites | A fazer |
| 4. Entrevista e retificação | Roteiro, gravação, retificação, DLP/CID, Termo de CPT | A fazer |
| 5. Assinatura | Página pública, código, evidências, PDF com hash, dossiê | A fazer |
| 6. Comercial, indicadores, configurações | Painel, dashboard, telas de configuração e usuários | A fazer |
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

## Integrações

WhatsApp, e-mail, SMS, assinatura e agenda ficam atrás de interfaces em `src/lib/adapters`. Em desenvolvimento as implementações `fake` só escrevem no console. Os textos-modelo não levam dado de saúde nem status (RN09) e avisam que a entrevista será gravada.

## Variáveis de ambiente

Veja `.env.example`. A `SUPABASE_SERVICE_ROLE_KEY` é usada só no servidor e nunca deve ir para o navegador nem para o repositório.

## Pontos em aberto (valores provisórios)

Colunas do relatório da Planium, modelos reais de declaração/termo/roteiro por operadora, lista final de status e motivos, regras de triagem, provedores de WhatsApp/e-mail/SMS/assinatura, prazo de retenção (parâmetros `retencao_*`) e hospedagem definitiva (projeto Supabase em sa-east-1).
