# Fase 4 — implantação do Supabase Auth

Esta entrega é aditiva: não remove usuários, contas de preview ou sessões em massa. Técnicos continuam autenticando no Portal Técnico por PIN.

## 1. Banco

Execute `migration-auth-phase4.sql` no SQL Editor do Supabase. A migration adiciona metadados de convite/vínculo e uma chave estrangeira não validada para `auth.users`; ela não faz backfill e ainda não torna `auth_user_id` obrigatório.

## 2. Backend

Configure no ambiente de produção:

- `SUPABASE_SERVICE_ROLE_KEY`: necessária para listar e convidar usuários Auth. Nunca expor no frontend.
- `AUTH_SITE_URL`: URL oficial do frontend, sem barra final.
- `AUTH_REDIRECT_URLS`: lista separada por vírgulas contendo somente produção e os localhost autorizados.
- `LEGACY_APP_AUTH_LOGIN_ENABLED=true`: manter durante a validação inicial.

Depois que todos os administradores e operadores reais tiverem confirmado o acesso pelo Supabase Auth, altere `LEGACY_APP_AUTH_LOGIN_ENABLED=false`. Sessões legadas já abertas continuam válidas até expirar ou serem revogadas; novos logins legados passam a receber HTTP 410.

## 3. Supabase Auth

No painel do Supabase:

1. Em URL Configuration, defina a Site URL de produção e adicione somente os Redirect URLs usados em produção, preview aprovado e `http://localhost:3000` quando necessário.
2. Configure SMTP próprio. A recomendação operacional é Resend com domínio corporativo verificado.
3. Revise limites de envio e valide senha, link mágico, convite e recuperação antes de desativar o login legado.

## 4. Reconciliação

Em Configurações > Usuários, revise a tabela de contas Auth. Vincule/convida somente administradores e operadores confirmados. Contas classificadas como `preview`, `technician` ou `unmapped` não recebem acesso automaticamente e não são excluídas.

## 5. Corte e monitoramento

Teste local, preview e produção. Nas primeiras 48 horas, monitore respostas 401/403, entrega de e-mails, convites, recuperações, alterações de perfil, desativações e revogações em `activity_logs`.
