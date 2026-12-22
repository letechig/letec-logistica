/# Guia Para Agentes Codex - LetecLog

## Contexto do Sistema

O LetecLog e o sistema operacional da Letec para controle de pragas, higienizacao e servicos recorrentes. Ele apoia a rotina operacional de ponta a ponta: planejamento, execucao, acompanhamento, historico e comunicacao com clientes e tecnicos.

As areas centrais do produto sao:

- operacao;
- agenda;
- OS e servicos;
- clientes;
- rotas;
- tecnicos;
- frota;
- estoque;
- dashboard;
- historico.

Ao trabalhar no projeto, trate o LetecLog como um sistema em uso operacional real. Mudancas pequenas podem afetar agenda, atendimento, execucao em campo, historico e comunicacao.

## Regras de Manutencao Segura

- Antes de alterar qualquer fluxo, revise os arquivos existentes e entenda o comportamento atual.
- Antes de criar componentes, telas, funcoes ou estilos novos, procure componentes e padroes ja existentes para reaproveitar.
- Nao invente dados, tabelas, colunas, entidades, status, permissoes ou fluxos sem verificar no codigo, nos scripts SQL ou na documentacao do projeto.
- Preserve fluxos existentes, especialmente agenda, clientes, OS/servicos e portal tecnico.
- Implemente mudancas por etapas pequenas, validaveis e reversiveis.
- Evite refatoracoes amplas junto com mudancas funcionais. Quando a refatoracao for necessaria, separe claramente o objetivo e o risco.
- Respeite funcoes globais, handlers inline e dependencias legadas ate confirmar que podem ser movidos com seguranca.
- Ao modificar integracoes externas, como WhatsApp/Evolution API, CEP, mapas, Supabase ou rotas do backend, verifique o fluxo completo antes de concluir.

## Banco de Dados

- Antes de alterar banco de dados, explique o impacto esperado.
- Toda mudanca em schema, migration, tabela, coluna, indice, relacionamento ou politica de acesso deve ser justificada pelo fluxo existente.
- Nao crie migrations ou scripts SQL sem verificar os arquivos `supabase-setup.sql` e `migration-*.sql`.
- Considere compatibilidade com dados existentes e ambientes ja implantados.
- Mudancas que afetem agenda, servicos, clientes, tecnicos, estoque ou historico devem prever como registros antigos continuam funcionando.

## Padrao Visual e Experiencia

- Mantenha um visual moderno, limpo, responsivo e operacional.
- Priorize clareza, velocidade de leitura e uso repetido durante a rotina de trabalho.
- Evite telas decorativas demais quando a necessidade principal for operar, comparar, filtrar ou agir rapidamente.
- Preserve consistencia com cores, botoes, formularios, tabelas, cards, modais e navegacao ja existentes.
- Garanta boa experiencia em desktop e mobile, com prioridade para o mobile dos tecnicos.
- No portal tecnico, favoreca acoes diretas, textos claros, botoes tocaveis e fluxos simples para uso em campo.

## Clientes

Ao mexer em Clientes, considere o dominio completo, nao apenas o cadastro basico. Verifique impactos em:

- contatos;
- locais ou unidades;
- servicos e OS;
- contratos;
- historico;
- WhatsApp;
- recorrencia;
- deduplicacao.

Evite criar novos campos, tabelas ou telas de clientes sem confirmar como eles se relacionam com os dados e fluxos ja existentes. Qualquer mudanca em Clientes deve preservar a capacidade de agendar, localizar, contatar, acompanhar historico e evitar duplicidade.

## Forma de Trabalho Esperada

- Leia primeiro, altere depois.
- Prefira reaproveitar antes de criar.
- Prefira mudancas pequenas antes de reescrever.
- Prefira comportamento existente antes de introduzir um novo fluxo.
- Teste os caminhos principais afetados pela mudanca.
- Registre riscos quando uma alteracao puder afetar operacao, agenda, clientes, tecnicos, banco de dados ou comunicacao.
