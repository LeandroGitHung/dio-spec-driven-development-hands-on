---
title: "Refúgio: Refúgio Final"
type: "Referência"
sources:
  - id: sobreviventes-source-regras-multiplayer
    resource: repo://knowledge/sources/sobreviventes-regras-multiplayer.md
generated: { by: "opencode", at: "2026-12-29T00:00:00.000Z" }
---

# Refúgio: Refúgio Final

Objetivo de vitória individual. Fonte: [regras da mesa](../../knowledge/sources/sobreviventes-regras-multiplayer.md).

## Gating de entrada

Chegar ao setor do Refúgio com **Moral ≥ 4**, **≥ 1 Personagem vivo** e **3 pontos de recursos** acumulados. A capacidade é `ceil(n / 2)` jogadores; se mais candidatos chegarem na mesma **Rodada**, uma **votação** entre os presentes decide quem entra (empate decidido por maior Moral).

Quem perde os 2 personagens vira **narrador fantasma**: não joga mais, mas continua votando no Refúgio dos demais até o fim da partida. Sem Refúgio ao fim da **Rodada 15**, vence a maior soma de `moral + recursos + personagens vivos`.

## Dados

```yaml
type: refugio
id: refugio-final
name: Refúgio Final
vagas: ceil(n/2)
moral-minima: 4
recursos-minimos: 3
```
