# Agenda — app no celular (PWA)

App de agenda (drone, consultório, som, família) que abre por um link, vira ícone na tela do celular,
grava direto no **Google Agenda** e funciona **sem internet**: o que você marca fica numa fila e vai
sozinho para o Google quando a conexão volta.

Não precisa do Claude. Cada pessoa entra com a própria conta Google.

## O que o app faz

- Caixa rápida: escreva ou fale *"casamento dia 14 11 2027 tatek com João"* → confirma → marcado.
  A frase é lida no próprio celular (funciona sem sinal).
- Cores por área; semana em lista com horários grandes; aviso de choque de horário.
- Pessoas (família e equipe) em **Ajustes**: quem estiver marcado recebe **convite do Google Agenda**.
- Sem internet: mostra a última semana salva e guarda o que você marcar. Ao voltar a conexão, envia sozinho
  (no Android, até com o app fechado, se o login ainda estiver válido; se não, ao abrir ele pede um toque em **Sincronizar**).
- Notificações: quem toca o aviso no celular é o app **Google Agenda** (instale em cada celular). Ele avisa mesmo
  com este app fechado, e é assim que família e funcionários recebem os convites.
- Enviar a semana ou um compromisso pelo WhatsApp.

## Passo 1 — Chave do Google (uma vez, ~15 min, grátis)

1. Entre em https://console.cloud.google.com com sua conta Google e crie um projeto chamado **Agenda**.
2. Menu **APIs e serviços → Biblioteca** → procure **Google Calendar API** → **Ativar**.
3. Menu **Google Auth Platform** (ou "Tela de permissão OAuth") → **Começar**:
   - Nome do app: `Agenda`; e-mail de suporte: o seu.
   - Público: **Externo**.
   - Contato: seu e-mail → Criar.
4. Em **Público** → **Usuários de teste** → adicione o Gmail de cada familiar e funcionário que vai usar o app
   (até 100). Quem não estiver na lista não consegue entrar.
5. Em **Acesso a dados** → **Adicionar escopos** → marque:
   - `.../auth/calendar.events`
   - `.../auth/calendar.calendarlist.readonly`
   → Salvar.
6. Em **Clientes** → **Criar cliente** → tipo **Aplicativo da Web**:
   - Origens JavaScript autorizadas: o endereço onde o app vai ficar (ex.: `https://SEU-USUARIO.github.io`)
     e, para testar no computador, `http://localhost:5210`.
   - Criar → copie o **ID do cliente** (termina em `.apps.googleusercontent.com`).
7. Abra `config.js` e cole o ID entre as aspas de `clientId`.

> Ao entrar pela primeira vez aparece "O Google não verificou este app". É normal enquanto o app está em teste:
> toque em **Continuar**. O login vale por 1 hora; depois disso o app pede um toque em **Sincronizar** para renovar.

## Passo 2 — Colocar no ar (grátis)

Qualquer hospedagem de site estático serve. Com GitHub Pages:

```powershell
cd D:\ANDERSON\AgendaApp
gh repo create agenda-app --public --source . --push
gh api -X POST repos/{owner}/agenda-app/pages -f "source[branch]=main" -f "source[path]=/"
```

O link fica `https://SEU-USUARIO.github.io/agenda-app/`. Esse endereço (sem o `/agenda-app/`) é o que vai no passo 1.6.

## Passo 3 — Ícone na tela do celular

- **Android (Chrome):** abra o link → aparece "Instalar app" (ou menu ⋮ → **Instalar app** / **Adicionar à tela inicial**).
  Também dá para instalar em **Ajustes** dentro do app.
- **iPhone (Safari):** abra o link → botão Compartilhar → **Adicionar à Tela de Início**.

## Família e equipe

- **Só receber os avisos:** cadastre a pessoa em **Ajustes** e marque-a nos compromissos. Ela recebe o convite
  no app Google Agenda dela. Não precisa instalar este app.
- **Ver a agenda inteira:** no Google Agenda (computador) → Configurações da sua agenda → Compartilhar com
  pessoas específicas → e-mail dela → "Ver todos os detalhes do evento".
- **Também marcar compromissos na sua agenda:** compartilhe com "Fazer alterações nos eventos", adicione a pessoa
  como usuário de teste (passo 1.4), ela instala o app, entra com o Google dela e em **Ajustes → Agenda usada**
  escolhe a sua agenda.

## Arquivos

| Arquivo | Para quê |
|---|---|
| `index.html` | Tela do app |
| `app.js` | Lógica: login Google, semana, caixa rápida, fila sem internet |
| `store.js` | Banco local do celular e envio da fila (usado também em segundo plano) |
| `sw.js` | Service worker: abre sem internet e sincroniza em segundo plano |
| `config.js` | ID do cliente Google |
| `manifest.webmanifest`, `icons/` | Nome e ícone na tela do celular |

Ao mudar o app, aumente a versão em `sw.js` (`agenda-v1` → `agenda-v2`) para os celulares pegarem a atualização.
