/**
 * Testes da escolha do agente pela caixa de entrada do Chatwoot.
 *
 * O que está em jogo: o mesmo Chatwoot atende a LP da Neurotrading (Fellipe) e o
 * site do Verde das Cidades (Olivia). Um visitante nunca pode ser atendido pelo
 * agente do outro projeto — nem por erro de configuração.
 *
 * (Danielle Gurgel — Neurotrading, 2026-12-05)
 */

import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../config/config.js";
import { escolherAgenteDaCaixa } from "./neurotrading-chatwoot-canal-entrada.js";

/** Configuração parecida com a de produção: Fellipe primeiro (padrão), Olivia depois. */
function configuracao(bindings: OpenClawConfig["bindings"]): OpenClawConfig {
  return {
    agents: {
      list: [
        { id: "fellipe", workspace: "/tmp/workspace-fellipe" },
        { id: "axon", workspace: "/tmp/workspace-fortis" },
        { id: "olivia", workspace: "/tmp/workspace-olivia" },
      ],
    },
    bindings,
  } as OpenClawConfig;
}

/** Vínculos do WhatsApp que existem em produção e não podem interferir no Chatwoot. */
const VINCULOS_DO_WHATSAPP = [
  { agentId: "fellipe", match: { channel: "whatsapp" } },
  { agentId: "fellipe", match: { channel: "api-meta" } },
];

describe("escolherAgenteDaCaixa", () => {
  it("caixa sem vínculo vai para o agente padrão (a LP continua com o Fellipe)", () => {
    const cfg = configuracao([...VINCULOS_DO_WHATSAPP]);
    expect(escolherAgenteDaCaixa(cfg, 2)).toEqual({
      tipo: "agente",
      agentId: "fellipe",
      origem: "padrao",
    });
  });

  it("caixa vinculada vai para o agente do vínculo", () => {
    const cfg = configuracao([
      ...VINCULOS_DO_WHATSAPP,
      { agentId: "olivia", match: { channel: "chatwoot", accountId: "3" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 3)).toEqual({
      tipo: "agente",
      agentId: "olivia",
      origem: "vinculo",
    });
  });

  it("o vínculo de uma caixa não muda o agente das outras", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "chatwoot", accountId: "3" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 2)).toEqual({
      tipo: "agente",
      agentId: "fellipe",
      origem: "padrao",
    });
  });

  it("aceita o número da caixa com espaços em volta no vínculo", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "chatwoot", accountId: " 3 " } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 3)).toMatchObject({ tipo: "agente", agentId: "olivia" });
  });

  it("vínculo para agente que não existe é recusado, nunca cai no agente padrão", () => {
    const cfg = configuracao([
      { agentId: "olivya", match: { channel: "chatwoot", accountId: "3" } },
    ]);
    const escolha = escolherAgenteDaCaixa(cfg, 3);
    expect(escolha.tipo).toBe("recusa");
    expect(escolha).toMatchObject({ motivo: expect.stringContaining("olivya") });
  });

  it("caixa vinculada a dois agentes é recusada", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "chatwoot", accountId: "3" } },
      { agentId: "fellipe", match: { channel: "chatwoot", accountId: "3" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 3).tipo).toBe("recusa");
  });

  it("mensagem sem número de caixa é recusada", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "chatwoot", accountId: "3" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, undefined).tipo).toBe("recusa");
  });

  it("vínculo sem caixa (sem accountId ou com '*') não é considerado", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "chatwoot" } },
      { agentId: "olivia", match: { channel: "chatwoot", accountId: "*" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 3)).toEqual({
      tipo: "agente",
      agentId: "fellipe",
      origem: "padrao",
    });
  });

  it("vínculo de outro canal com o mesmo número não é confundido com caixa do Chatwoot", () => {
    const cfg = configuracao([
      { agentId: "olivia", match: { channel: "telegram", accountId: "3" } },
    ]);
    expect(escolherAgenteDaCaixa(cfg, 3)).toMatchObject({ agentId: "fellipe", origem: "padrao" });
  });
});
