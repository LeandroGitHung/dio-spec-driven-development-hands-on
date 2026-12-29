# INSTRUCTIONS.md — brief da wiki

Esta wiki é a **base de conhecimento dos jogos** do Game Copilot. Ela contém **apenas conhecimento de jogo** — nada de documentação de projeto (arquitetura, processos e decisões vivem nos docs da raiz: `SCOPE.md`, `ARCHITECTURE.md`, `AGENTS.md`).

## Organização: um jogo por pasta

Cada jogo tem uma pasta com o slug do título (`openwiki/<game-slug>/`), contendo:

- `schema.md` — tabela `type | dir | fields | ...` com os tipos de página, diretórios e campos obrigatórios do jogo (a spec daquele conhecimento; guia `knowledge-loader` e `npm run check:wiki`);
- `world-map.md` (ou equivalente) — o esqueleto curado do mundo e o gating;
- `index.md` — índice de páginas do jogo;
- páginas de entidades do jogo (níveis/áreas/objetos/personagens), geradas e curadas a partir de fontes registradas.

**Jogo novo = pasta nova** com `schema.md`, `world-map.md`, `index.md` e fontes daquele jogo. `GAME_SLUG` seleciona o `KnowledgeIndex` e a `ProgressionStrategy`; `WORLD_ADVISOR_GAME` seleciona o escopo `openwiki/<game>/` do retrieval MCP.

## Estado atual

- `super-mario-world/` — 39 páginas (ingestão do detonado PC do Paulo + validação canônica via Super Mario Wiki).
- `sobreviventes/` — **Sobreviventes — Versão Multiplayer**: 13 páginas de entidade (6 setores, 4 recursos, 2 ameaças, 1 refúgio) + `schema.md`, `world-map.md`, `index.md`, a partir de `knowledge/sources/sobreviventes-regras-multiplayer.md`.

## Regras de conteúdo (obrigatórias)

1. **Somente conhecimento de jogo**: mundo, progressão, gating, itens, personagens, estratégias. Nunca arquitetura do projeto, componentes, processos ou issues.
2. **Provenance em toda página**: `sources` apontando o detonado/fonte; afirmações materializadas como Claims com evidência.
3. **Prosa em português (pt-BR)**; identificadores canônicos em inglês kebab-case.
4. **Fail fast**: página fora do schema do jogo é erro de validação, não conteúdo aceito.

## Vocabulário (por jogo)

- **super-mario-world**: perfis `casual`, `completionist`, `speedrunner`; eventos `area_entered`, `level_started`, `level_completed`, `inventory_opened`, `boss_engaged`. **Avoid**: "quest", "batalha", "grafo tipado".
- **sobreviventes**: `Jogador`, `Personagem`, `Rodada`, `Turno`, `Setor`, `Moral`, `Refúgio`; eventos `moral_changed`, `alliance_declared`, `refuge_vote` (além dos compartilhados). **Avoid**: `"walking-dead"` como identificador.
