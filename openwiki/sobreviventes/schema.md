---
title: "Sobreviventes — schema do conhecimento"
type: "Referência"
sources:
  - id: sobreviventes-source-regras-multiplayer
    resource: repo://knowledge/sources/sobreviventes-regras-multiplayer.md
generated: { by: "opencode", at: "2026-12-29T00:00:00.000Z" }
---

# Sobreviventes — schema do conhecimento

O conhecimento de Sobreviventes nesta wiki é organizado em quatro tipos de página. Cada página é markdown com bloco `yaml` (Dados) ou frontmatter YAML estruturado + prosa em português com a evidência da fonte. Identificadores em inglês kebab-case (`posto-de-gasolina`, `zumbi-alfa`).

## Tipos de página

| `type` | Diretório | Campos obrigatórios | Papel |
|---|---|---|---|
| `setor` | `setores` | `id`, `name`, `kind`, `saqueio-por-rodada` | Espaço do tabuleiro, comum ou especial |
| `recurso` | `recursos` | `id`, `name`, `efeito` | Carta de recurso disputada pelos jogadores |
| `ameaca` | `ameacas` | `id`, `name`, `vida`, `frequencia-rodadas`, `ataque-combinado` | Horda ou zumbi alfa |
| `refugio` | `refugio` | `id`, `name`, `vagas`, `moral-minima`, `recursos-minimos` | Gating final de entrada e votação |

## Shape canônico de um `setor`

```yaml
type: setor
id: fazenda
name: Fazenda
kind: especial
saqueio-por-rodada: 1
```

Prosa em português do Brasil. Toda página declara `sources` com provenance das regras da mesa — afirmação sem fonte não é conhecimento.
