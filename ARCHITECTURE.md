# ARCHITECTURE · Game Copilot

> Arquitetura e componentes do sistema. Escopo e decisões em [SCOPE.md](./SCOPE.md).
> Stack: TypeScript strict (NestJS 12) · Vitest · Python/uv (`WorldAdvisor`) · MQTT/EMQX 5 · OpenWiki (OKF v0.2) · OpenCode + Skills do Matt Pocock como processo de desenvolvimento.

## 1. Visão geral

```mermaid
flowchart TD
    subgraph Sim ["Playthrough (simulação do jogo)"]
        PR["playthrough-runner<br/>lê uma fita do jogo e publica"]
    end

    subgraph Broker ["EMQX 5 — podman compose (sem credenciais)"]
        B["MQTT broker<br/>tópicos game/# · QoS 1"]
    end

    EB["MqttEventBus = contrato EventBusService<br/>publish → ClientProxy.emit · subscribe ← @EventPattern('game/#')"]

    subgraph Consumers ["Consumidores"]
        PP["PlayerProfiler<br/>regras · determinístico"]
        PA["ProgressionAdvisor<br/>regras · determinístico"]
        WA["WorldAdvisor<br/>Python · LLM · processo separado"]
    end

    subgraph KB ["Base de conhecimento — camada única, por jogo"]
        W["openwiki/&lt;game&gt;/ (OKF v0.2)<br/>schema.md · frontmatter = dado · prosa = texto"]
        L["knowledge-loader<br/>schema.md + frontmatter → índice por jogo"]
    end

    subgraph Out ["Saída"]
        UI["console-ui<br/>assina game/recommendations"]
    end

    PR --> EB
    EB -->|publish| B
    B -->|@EventPattern 'game/#'| EB
    EB -->|telemetria| PP
    EB -->|telemetria| PA
    EB -->|profile_changed| WA
    W --> L
    L -->|"KnowledgeIndex (GAME_SLUG)"| PA
    W -->|openwiki_search / openwiki_read| WA
    PP -->|"publica game/profile_changed"| EB
    PA -->|"publica game/recommendations"| EB
    WA -->|"publica game/recommendations"| EB
    EB --> UI
```

Princípios:

- **Um só contrato de evento** governa os consumidores — a spec define o evento; o transporte é substituível sem tocar nas regras.
- **Determinismo onde importa**: profiler e progression advisor são agregação/regras (testáveis, instantâneos).
- **A wiki é a única fonte de conhecimento**: o frontmatter OKF alimenta o motor; a prosa alimenta a leitura rica. Não existe `graph.ts` paralelo (impossível haver drift entre as camadas).
- **Fronteira multi-jogo**: `gameSlug` no envelope, `openwiki/<game>/schema.md` como spec de cada jogo, `GAME_SLUG` selecionando `KnowledgeIndex` + `ProgressionStrategy` e `WORLD_ADVISOR_GAME` no agente — um só motor, uma só wiki estruturada, um só agente; ver [ADR-0003](./docs/adr/0003-multi-game-fronteira.md).

## 2. Componentes do sistema

### 2.1 `playthrough-runner` (a "fita" do jogo)

- Lê uma fita JSON (`src/game/fitas/<game>/<perfil>.json`) com `delayMs`, `topic` e `data`, valida o `topic` contra `GAME_EVENT_MAP[gameSlug]`, preenche `playerId` (por evento, ou `sessionId` como fallback) e `gameSlug`, e publica cada entrada no `EventBus` com o `ts` acumulado da sessão, respeitando `delayMs ÷ speed`. Cada publicação é drenada antes da próxima para preservar a ordem observável.
- Representa o "jogo rodando" — no mundo real, seria o componente que captura a telemetria da tela de jogo (fora de escopo).
- 3 fitas oficiais por jogo (`casual.json`, `completionist.json`, `speedrunner.json`) em `src/game/fitas/super-mario-world/` e `src/game/fitas/sobreviventes/` (§6), selecionadas por `--game=<slug>` (default `GAME_SLUG` ou `super-mario-world`).

### 2.2 `event-bus` (a seam do sistema)

- **Contrato abstrato `EventBusService`**: `publish(event)` (o tópico é `event.type`), `subscribe(topic, handler)` e `drain(): Promise<void>`, tipados por evento. É o que os consumidores injetam.
- **`MqttEventBus`**: única implementação de runtime, resolvida por `EventBusModule` via `useClass`. `publish` usa `ClientProxy.emit` com `MqttRecordBuilder.setQoS(1)`; `deliver` entrega as mensagens recebidas pela ponte `@EventPattern("game/#", { qos: 1 })`; `drain` espera os acks e um curto silêncio (timeout 2s) antes do `app.close()`.
- **Double de teste**: `tests/helpers/event-bus-double.ts` implementa o mesmo contrato de forma síncrona. Não existe transporte in-memory no runtime — a CI roda sem broker.
- Detalhes e alternativas em [ADR-0001](./docs/adr/0001-mqtt-emqx.md).

### 2.3 `player-profiler` (determinístico)

- Assina a telemetria, mantém o estado **por `(sessionId, playerId)`** e **publica `game/profile_changed`** com `playerId`/`gameSlug` quando a inferência muda.
- Perfis: `casual`, `completionist`, `speedrunner` nos dois jogos; `BOOTSTRAP_EVENTS = 5` antes da primeira inferência. Sinais por jogo (derivados dos eventos + timestamps):

| Perfil | Super Mario World | Sobreviventes |
|---|---|---|
| `casual` | Poucas áreas visitadas; níveis sem secret exits; longos intervalos; `inventory_opened` frequente | Padrão quando não há sinais de saqueio/velocidade |
| `completionist` | Dragon Coins e secret exits frequentes; inspeção e revisita de áreas; power-ups variados | ≥2 saqueios (`exit: "saqueio"`) em setores especiais (`specialSectors` do `KnowledgeIndex`) ou ≥4 coletas (`inventory_opened` com `reason: "saqueio"`) |
| `speedrunner` | Deltas curtos `level_started → level_completed`; direto ao castelo; quase nenhum desvio | Mediana de `durationMs` < 60s sem saqueio em setor especial |

- A inferência é **agregação com regras declaradas** (thresholds simples, ordenados por força do sinal) — o perfil não é decidido por LLM.

### 2.4 `progression-advisor` (determinístico)

- Assina telemetria + `game/profile_changed`, consulta o `KnowledgeIndex` e publica em `game/recommendations`. Cada jogo injeta sua `ProgressionStrategy` via `GAME_SLUG` (`src/domain/progression/progression-strategies.ts`), reutilizando o mesmo serviço Nest e o mesmo contrato de saída (`source`/`message`/`evidence`).
- Regras de Super Mario World (v1):
  - **Próximo objetivo por perfil**: casual → próximo castelo no caminho principal; completionist → segredo faltante na área atual; speedrunner → rota mais curta até o próximo boss.
  - **Gating detectado**: chegou numa área cujo acesso depende de Switch Palace/saída secreta não concluída → recomenda concluir o pré-requisito (o *momento da demo*: Forest of Illusion, §6).
  - **Power-up**: antes de `boss_engaged`, sugere o power-up certo se o inventário não o tem (ex.: Cape Feather para castelo).
- Regras de Sobreviventes, em ordem de prioridade:
  1. **Gating do Refúgio** (`moral ≥ 4`, ≥1 personagem vivo, ≥3 recursos, vaga/votação) → `openwiki/sobreviventes/refugio/*.md`.
  2. **Zumbi alfa sem ataque combinado** (`boss_engaged` com `combined: false`) → `ameacas/*.md`.
  3. **Saqueio disponível em setor especial** → `setores/*.md`.
  4. **Risco de moral baixa / roubo / traição** → `recursos/*.md`.
  5. Jogador eliminado = “narrador fantasma”: só recomenda votação no Refúgio (`refugio`).

### 2.5 `world-advisor` (agente Python, fora do caminho determinístico)

- Processo separado em `agents/world-advisor/`, conectado ao mesmo EMQX. Assina **somente** `game/profile_changed` — telemetria não dispara o agente.
- Retrieval da prosa da wiki via MCP stdio (`openwiki mcp --host opencode`): `openwiki_search`/`openwiki_read` no escopo `openwiki/<WORLD_ADVISOR_GAME>/` (default `super-mario-world`) e de até `WORLD_ADVISOR_MAX_PAGES` páginas/seções; query inclui o nome do jogo e o `client_id` MQTT é `world-advisor-<game>`.
- `AdviceModel` usa LangChain/`ChatOpenAI` sobre OpenRouter (`google/gemma-4-31b-it` por default) com structured output Pydantic (`message` + `wikiPage`) e prompt em pt-BR.
- Publica `game/recommendations` com `source: "world-advisor"`, `evidence.wikiPage` **exatamente igual** a uma página lida no retrieval e `events: ["game/profile_changed"]`. Página inventada, retrieval/LLM falhando ou perfil repetido para o mesmo Jogador (dedupe em memória por `(sessionId, playerId, profile)`) → **não publica** (falha fechada, no máximo um retry).
- As regras de `PlayerProfiler` e `ProgressionAdvisor` não conhecem LLM, MCP nem o agente: o contrato de eventos é a única interface entre eles.

### 2.6 `knowledge-loader` + `openwiki/` (a camada de conhecimento)

- **`openwiki/`**: a base de conhecimento dos **jogos**, no formato **OKF v0.2** (markdown com frontmatter estruturado + evidências), commitada no repo e **organizada por jogo** (`openwiki/<game-slug>/` — hoje `super-mario-world/` com 39 páginas e `sobreviventes/` com 13 páginas de entidade). Jogo novo = pasta nova com `schema.md` (tabela `type | dir | fields | ...`), `world-map.md`, `index.md` e páginas de entidade; a base é curada a partir de fontes do jogo (`knowledge/sources/`), com proveniência declarada. **A wiki contém apenas conhecimento de jogo** — a documentação do projeto vive nos docs da raiz (`SCOPE.md`, `ARCHITECTURE.md`, `AGENTS.md`).
- **`openwiki/<game>/schema.md`** é a spec daquele jogo: define os tipos, diretórios e campos obrigatórios do frontmatter; guia `knowledge-loader` e `scripts/check-wiki.mjs` (fail-fast: `${file}: campo obrigatório "${field}" ausente`). O `knowledge-loader` monta o `KnowledgeIndex` multi-jogo (`entities: Record<string, GameEntity[]>`), consumido pelo motor de regras e pela seleção de `ProgressionStrategy`.
- Exemplo de página de nível (SMW):

```markdown
---
type: level
id: forest-of-illusion-4
name: Forest of Illusion 4
area: forest-of-illusion
kind: main
exits:
  - kind: normal
    goes-to: forest-of-illusion-3
  - kind: secret
    goes-to: forest-secret-area
    requirement: keyhole
prerequisites: [forest-of-illusion-2]
rewards: [dragon-coin]
boss: false
---
Atrás do bloco "!" há uma keyhole escondida...
```

- **`knowledge-loader`**: varre `openwiki/`, lê o `schema.md` de cada jogo, faz parse do frontmatter e monta o **`KnowledgeIndex`** em memória (SMW: áreas, níveis, exits, pré-requisitos, recompensas, power-ups; Sobreviventes: setores, recursos, ameaças, refúgio). É o que o `ProgressionAdvisor` e o `PlayerProfiler` consultam — determinístico e testável.
- **`openwiki/INSTRUCTIONS.md`** (regras do OpenWiki) define a convenção multi-jogo e a separação entre conhecimento de jogo e documentação do projeto; o corpo em prosa de cada página é a leitura rica do conteúdo.
- **`npm run check:wiki`** (`scripts/check-wiki.mjs`) valida os campos obrigatórios de todas as entidades contra o `schema.md` de cada jogo (`52 páginas de entidade com schema completo ✓`). **`openwiki visualize`** gera o grafo interativo do mundo — material do slide.

### 2.7 `console-ui`

- Assina `game/recommendations` e imprime formatado, marcando a origem:

```text
[12,4s] area_entered  forest-of-illusion
  ▸ ProgressionAdvisor (perfil: casual)
    Você está dando voltas na Forest of Illusion. A saída para o próximo mundo
    é o secret exit da Forest of Illusion 4.
    Procure a keyhole atrás do bloco "!" — leve a Cape Feather para atravessar
    a área alta sem tomar dano.
```

### 2.8 Infra (MQTT)

- **`compose.yaml`**: `emqx/emqx:5`, somente a porta `1883:1883`, healthcheck via `emqx_ctl status`. Sem usuário, senha ou dashboard exposto; conexões anônimas.
- **`npm run broker:up` / `broker:down`**: `podman compose up -d` / `down` (scripts npm); `npm run demo` sobe o broker automaticamente.
- **`src/infrastructure/mqtt/mqtt-config.ts`**: `MQTT_URL` (padrão `mqtt://127.0.0.1:1883`, sobreponível por env), opções do microserviço (`subscribeOptions.qos = 1`, graceful shutdown).
- **`src/infrastructure/mqtt/broker.ts`**: espera a porta abrir, inicia o observador `mqttx sub -t 'game/#'` (devDependency `mqttx-cli`) e **só libera a publicação depois do `Subscribed to game/#`**; o CLI é lento para iniciar e sem essa sincronização a fita passaria antes da subscrição.
- **`npm start`**: microserviço MQTT puro (`NestFactory.createMicroservice`), sem adapter HTTP; exige broker já rodando.
- **Payload no broker**: envelope Nest `{ pattern, data: { type, sessionId, playerId, gameSlug, ts, data } }` — o consumidor vê apenas o envelope interno.

## 3. Estrutura de pastas (NestJS com camadas DDD)

```text
dio-spec-driven-development-hands-on/
├── package.json / tsconfig.json / vitest.config.ts / compose.yaml
├── AGENTS.md / CODING_STANDARDS.md / GLOSSARY.md / docs/adr/ / docs/agents/
├── docs/openwiki-setup.md           # guia de setup da base de conhecimento
├── knowledge/sources/               # digests das fontes (detonado, SM Wiki, regras de Sobreviventes)
├── openwiki/                        # base de conhecimento dos jogos (OKF v0.2)
│   ├── INSTRUCTIONS.md              # brief: apenas conhecimento de jogo, multi-jogo
│   ├── quickstart.md                # índice dos jogos + retrieval
│   ├── super-mario-world/           # um jogo por pasta (slug do título)
│   │   ├── schema.md                # tipos, diretórios e campos obrigatórios
│   │   ├── world-map.md             # esqueleto curado + gating
│   │   ├── areas/ · levels/ · power-ups/ · bosses/ · switch-palaces/
│   │   └── index.md
│   └── sobreviventes/               # Sobreviventes — Versão Multiplayer
│       ├── schema.md · world-map.md · index.md
│       └── setores/ · recursos/ · ameacas/ · refugio/
├── .github/workflows/ci.yml         # CI: typecheck + test + check:wiki
└── src/
    ├── domain/                      # PURO, sem Nest — entidades e regras
    │   ├── events/                  # os 10 tópicos canônicos + envelope game/#
    │   ├── knowledge/               # KnowledgeIndex multi-jogo
    │   ├── profiler/                # regras de inferência de perfil (funções puras)
    │   └── progression/             # ProgressionStrategy por jogo + regras puras
    ├── application/                 # Nest services (orquestração)
    │   ├── event-bus/               # contrato abstrato + MqttEventBus + ponte @EventPattern
    │   ├── game/                    # GAME_SLUG → KnowledgeIndex + ProgressionStrategy
    │   ├── profiler/                # PlayerProfiler service
    │   └── advisor/                 # ProgressionAdvisor service
    ├── infrastructure/              # adapters
    │   ├── knowledge/               # loader OKF → KnowledgeIndex (schema.md por jogo)
    │   └── mqtt/                    # config do microserviço + lifecycle do broker/MQTTX
    ├── game/                        # playthrough-runner + fitas/<game>/<perfil>.json
    └── presentation/                # console-ui
├── scripts/check-wiki.mjs           # validador do schema da wiki por jogo (CI)
└── tests/                           # suíte (vitest) + helpers/ (double do EventBus)
├── agents/world-advisor/            # agente Python separado (WORLD_ADVISOR_GAME)
└── package.json / tsconfig.json / vitest.config.ts / compose.yaml
```

## 4. Contratos

### 4.1 Eventos de telemetria (publicados em `game/telemetry/<tipo>`)

Os 10 tópicos `game/#` são: 8 `game/telemetry/*` (5 do SMW + 8 de Sobreviventes, com `area_entered`, `level_started`, `level_completed`, `inventory_opened`, `boss_engaged` compartilhados), `game/profile_changed` e `game/recommendations`. `GAME_EVENT_MAP` em `src/domain/events/game-events.ts` é a fonte de verdade dos tópicos permitidos por jogo.

**Super Mario World** (`gameSlug: "super-mario-world"`):

| Tipo | Payload (`data`) | Notas |
|---|---|---|
| `area_entered` | `{ area: AreaId }` | areas: `yoshis-island`, `donut-plains`, `forest-of-illusion`, `chocolate-island`, `valley-of-bowser`, `star-road`, `special-zone` |
| `level_started` | `{ level: LevelId }` | |
| `level_completed` | `{ level: LevelId, exit: "normal" \| "secret" \| "keyhole", durationMs: number }` | `durationMs` alimenta o sinal de speedrunner |
| `inventory_opened` | `{ reason: "check" \| "collect" }` | sinal de perfil |
| `boss_engaged` | `{ boss: BossId, level: LevelId }` | castelos/fortalezas |

**Sobreviventes — Versão Multiplayer** (`gameSlug: "sobreviventes"`):

| Tipo | Payload (`data`) | Notas |
|---|---|---|
| `area_entered` | `{ area: string }` | setor/área do tabuleiro (`fazenda`, `estrada`, `cidade-abandonada`, ...) |
| `level_started` | `{ level: string }` | início de rodada; reseta `specialLootedSectors` |
| `level_completed` | `{ level: string, exit: "saqueio" \| "recuo" \| "refugio", durationMs: number }` | saqueio em setor especial alimenta `completionist` |
| `inventory_opened` | `{ reason: "saqueio" \| "comercio" \| "roubo" }` | `saqueio` conta coleta; `roubo` afeta moral |
| `boss_engaged` | `{ boss: string, level: string, combined?: boolean }` | zumbi alfa; `combined: false` dispara dica antes do ataque combinado |
| `moral_changed` | `{ delta: number, moral: number, reason: string }` | gating do Refúgio (`moral ≥ 4`), traição (-2), roubo falho (-1) |
| `alliance_declared` | `{ allies: string[], broken?: boolean }` | aliança ou quebra |
| `refuge_vote` | `{ votedFor: string }` | votação no Refúgio (`ceil(n/2)`); também usado por eliminados |

Envelope comum de todo evento: `{ type, sessionId, playerId, gameSlug, ts, data }`, com `playerId`/`gameSlug` opcionais no tipo para retrocompatibilidade e sempre preenchidos pelo `playthrough-runner` e pelos serviços Nest/Python. No fio MQTT, `@nestjs/microservices` o transporta como `{ pattern: event.type, data: event }` (`ClientProxy.emit`); o adaptador Python do `WorldAdvisor` desembrulha esse envelope ao receber e o reconstrói ao publicar — é o que faz a ponte `@EventPattern("game/#")` entregar a recomendação ao console.

### 4.2 Eventos derivados

| Tópico | Publicado por | Payload |
|---|---|---|
| `game/profile_changed` | PlayerProfiler | `{ profile: "casual" \| "completionist" \| "speedrunner", confidence: number, signals: string[] }` + `playerId`/`gameSlug` |
| `game/recommendations` | ProgressionAdvisor | `{ source: "progression-advisor", profile, message: string, evidence: { wikiPage: string, events?: string[] } }` + `playerId`/`gameSlug` |
| `game/recommendations` | WorldAdvisor | `{ source: "world-advisor", profile, message: string (pt-BR), evidence: { wikiPage: string, events?: string[] } }` + `playerId`/`gameSlug` — `wikiPage` é a página lida via MCP em `openwiki/<game>/` |

### 4.3 Glossário (semilla para o `GLOSSARY.md` das skills)

- **Fita de playthrough**: sequência de eventos que simula uma sessão de jogo.
- **Telemetria de gameplay**: os eventos publicados pelo jogo no broker.
- **Gating**: pré-requisito que bloqueia acesso (Switch Palace, keyhole, boss derrotado).
- **Secret exit / keyhole**: saída alternativa de uma fase (alimenta completionist e Star Road).
- **Switch Palace**: ativa blocos "!" que desbloqueiam caminhos.
- *Avoid* no SMW: "quest" (Mario tem fases/objetivos, não quests), "batalha" (boss_engaged), "grafo tipado" (a wiki é a única camada).
- *Avoid* em Sobreviventes: `"walking-dead"` como identificador; o domínio usa `Jogador`, `Personagem`, `Rodada`, `Turno`, `Setor`, `Moral`, `Refúgio`.

## 5. Mundos de conhecimento

### 5.1 Super Mario World (esqueleto curado)

> **Fontes**: detonado **PC do Paulo** (PT-BR, ingestão primária) + **Super Mario Wiki** (validação canônica do gating — página *Secret exit*). Escolha registrada no Ticket #2 da etapa 01.
>
> | Fonte | Uso | Link |
> |---|---|---|
> | PC do Paulo — Detonado Super Mario World (2024, PT-BR) | **Ingestão primária** (texto completo, secret exits e Star World) | <https://www.pcdopaulo.com/2024/09/detonado-super-nintendo-super-mario.html> |
> | Super Mario Wiki — *Secret exit* | **Validação canônica do gating** (as 24 saídas secretas) | <https://www.mariowiki.com/Secret_exit> |
> | Super Mario Wiki — *Super Mario World* | Validação por nível/área | <https://www.mariowiki.com/Super_Mario_World> |
> | YouTube — Todas as Saídas Secretas | Referência visual das rotas | <https://www.youtube.com/watch?v=KjhSUdv5Lwo> |

Estrutura real simplificada para a demo (~5 áreas principais + camada secreta). As evidências exatas de cada página vêm do detonado na autoria da wiki.

| Área | Conteúdo | Papel no gating |
|---|---|---|
| **Yoshi's Island** (hub) | Fases 1–4, Yoshi's House, **Iggy's Castle** | Tutorial; boss libera Donut Plains |
| **Donut Plains** | Fases 1–4, **Green Switch Palace**, Donut Secret 1 (keyhole → **Star Road**), **Ludwig's Castle** | Switch Palace desbloqueia blocos "!" nos mundos seguintes; boss libera Forest of Illusion |
| **Forest of Illusion** | Fases com **múltiplas saídas** (labirinto: sem a saída secreta certa, repete-se a área), **Blue Switch Palace**, **Roy's Castle** | O **momento da demo**: casual entra em loop na floresta |
| **Chocolate Island** | Fases, Chocolate Secret, **Wendy's Castle** | Boss libera o acesso ao Valley of Bowser |
| **Valley of Bowser** | Fases 1–4, **Larry's Castle** (final) | Fim do caminho principal |
| **Star Road → Special Zone** | Acesso só por **secret exits/keyholes**; 8 níveis especiais | Conteúdo do completionist; expansão do conhecimento |

Power-ups como "equipamento": **Cape Feather** (voo — ideal para castelos), **Fire Flower**, **Yoshi** — o ProgressionAdvisor sugere qual levar ao `boss_engaged`.

### 5.2 Sobreviventes — Versão Multiplayer (`sobreviventes`)

> **Fonte primária**: `knowledge/sources/sobreviventes-regras-multiplayer.md` (regras coladas da mesa, sem material externo), com proveniência declarada em cada página de `openwiki/sobreviventes/`.

Ontologia em `openwiki/sobreviventes/schema.md`: `setor` (`id`, `name`, `kind`, `saqueio-por-rodada`), `recurso` (`id`, `name`, `efeito`), `ameaca` (`id`, `name`, `vida`, `frequencia-rodadas`, `ataque-combinado`), `refugio` (`id`, `name`, `vagas`, `moral-minima`, `recursos-minimos`). 13 páginas de entidade: 6 setores, 4 recursos, 2 ameaças, 1 refúgio.

Regras que orientam as recomendações: 3–6 Jogadores, 2 Personagens por Jogador; ≥2 setores por Jogador; setores especiais (`Fazenda`, `Posto de Gasolina`, `Farmácia`, `Quartel`) aceitam 1 Jogador por Rodada; ordem de turno por menor Moral (empate = dado); comércio só dentro do mesmo setor; roubo = 1 ação, 2 dados + Furtividade vs Força, falha = -1 Moral e -1 turno na próxima Rodada; quebrar aliança = -2 Moral; Infecção = 1 dado por Jogador vivo; zumbi alfa a cada 5 Rodadas no setor com mais marcadores, só ataque combinado (2+ Jogadores); Refúgio exige `Moral ≥ 4`, ≥1 Personagem vivo e ≥3 Recursos, abre por `ceil(n/2)` ou votação se exceder vagas (empate = maior Moral); na Rodada 15 sem Refúgio, vence `Moral + Recursos + Personagens vivos`; 4+ Jogadores adicionam setores e 1 carta de Evento extra por Rodada.

## 6. Sequências de demo (as 3 fitas por jogo)

| Fita | Roteiro de eventos | Saída esperada no console |
|---|---|---|
| **super-mario-world/casual.json** | Caminho principal, sem segredos, inventário consultado com frequência, pausas longas | Perfil `casual`; ao entrar na Forest of Illusion, **loop**: ProgressionAdvisor detecta o gating e aponta a saída secreta; a leitura rica da wiki complementa (keyhole + power-up) |
| **super-mario-world/completionist.json** | Secret exits, Switch Palaces, Dragon Coins, inventário constante, revisita áreas | Perfil `completionist`; dicas do que falta coletar por área; caminho para a Star Road |
| **super-mario-world/speedrunner.json** | Deltas curtos, direto aos castelos (Iggy → Ludwig → Roy → Wendy → Larry), zero desvios | Perfil `speedrunner`; ProgressionAdvisor dá o próximo objetivo; a leitura rica da wiki complementa a rota |
| **sobreviventes/casual.json** | 2 Jogadores (`ana`, `bruno`), saqueios comuns, Moral baixa, recuo | Perfis por Jogador; dicas de Recursos/Moral e risco de roubo |
| **sobreviventes/completionist.json** | 2 Jogadores, saqueios em setores especiais, coleta e votação de Refúgio | Perfil `completionist`; gating do Refúgio e setores especiais com evidência da wiki |
| **sobreviventes/speedrunner.json** | 2 Jogadores, rodadas curtas (<60s) sem saqueio especial | Perfil `speedrunner`; próximo objetivo e aviso de zumbi alfa |

`npm run demo -- fita=casual` (ou `npm run demo -- game=sobreviventes fita=completionist speed=0.1`) sobe o EMQX, espera o MQTTX confirmar a subscrição, publica a fita do jogo no broker e imprime as recomendações no console (com `[jogador: ...]` quando `playerId` está presente) enquanto os eventos aparecem no MQTTX. O jogo padrão vem de `GAME_SLUG` ou `--game=<slug>` (`super-mario-world`); a fita padrão é `casual`; `speed=<n>` acelera os delays. Para ver as duas origens na mesma fita, inicie o `world-advisor` com `WORLD_ADVISOR_GAME` compatível antes da demo (instruções em [`agents/world-advisor/README.md`](./agents/world-advisor/README.md)): o observador `mqttx sub -t 'game/#'` mostra `progression-advisor` e `world-advisor` publicando em `game/recommendations`.

## 7. Testes

- **Unitários por componente** com o double síncrono do contrato (`tests/helpers/event-bus-double.ts`) e fitas mínimas: profiler (sinais SMW/Sobreviventes → perfil, por `playerId`), progression (estratégia por jogo, gating → recomendação, narrador fantasma), loader (schema.md por jogo, frontmatter → índice; campo faltante = erro de schema da wiki), runner (gameSlug/playerId), console (formatação com origem/evidência/jogador).
- **`MqttEventBus`**: ClientProxy falso verifica tópico, envelope, QoS 1, entrega local isolada e drenagem com ack.
- **Contrato de eventos**: schema/tipo compartilhado — quebrar o payload quebra o build. A CI roda sem broker (`npm test` + `npm run typecheck` + `npm run check:wiki`).
- **`world-advisor`**: suíte Python (`uv run pytest`, 21 testes) com fakes de MCP, LLM e barramento — sem broker, chave de API ou servidor MCP; verifica `playerId`/`gameSlug`, escopo `openwiki/<game>/`, dedupe por Jogador e `client_id` por jogo; job separado na CI.
