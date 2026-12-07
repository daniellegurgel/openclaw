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
import {
  chaveDaConversa,
  escolherAgenteDaCaixa,
  extrairDadosMensagem,
} from "./neurotrading-chatwoot-canal-entrada.js";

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

/**
 * Cada projeto tem a sua conta no Chatwoot (1 = Neurotrading, 2 = Verde das Cidades), e o
 * número da conversa recomeça do 1 em cada conta. A conversa só é identificada pela conta
 * e pelo número juntos — senão a Olivia continuaria a memória de uma conversa da
 * Neurotrading, ou responderia nela. (Danielle Gurgel — Neurotrading, 2026-12-07)
 */
describe("conta da conversa", () => {
  /** Mensagem de visitante como o webhook do bot do Chatwoot manda (campos que o canal lê). */
  function mensagemDoVisitante(conta: unknown) {
    return {
      event: "message_created",
      message_type: "incoming",
      content: "Oi",
      id: 9001,
      conversation: { id: 5 },
      inbox: { id: 4 },
      account: conta === undefined ? undefined : { id: conta },
      sender: { id: 77, name: "Maria" },
    } as Parameters<typeof extrairDadosMensagem>[0];
  }

  it("a mesma conversa 5 em contas diferentes são conversas diferentes", () => {
    const daNeurotrading = chaveDaConversa({ accountId: 1, conversationId: 5 });
    const doVerde = chaveDaConversa({ accountId: 2, conversationId: 5 });
    expect(daNeurotrading).not.toBe(doVerde);
    expect(doVerde).toBe("chatwoot-2-conv-5");
  });

  it("a mensagem leva a conta de onde veio", () => {
    expect(extrairDadosMensagem(mensagemDoVisitante(2))).toMatchObject({
      accountId: 2,
      conversationId: 5,
      inboxId: 4,
      content: "Oi",
    });
  });

  it("mensagem sem conta é ignorada: não há onde responder", () => {
    expect(extrairDadosMensagem(mensagemDoVisitante(undefined))).toBeNull();
  });

  it.each([0, -1, 2.5, "2", null])("conta inválida (%j) é ignorada", (conta) => {
    expect(extrairDadosMensagem(mensagemDoVisitante(conta))).toBeNull();
  });
});
