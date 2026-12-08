/**
 * Testes do envio de resposta ao Chatwoot pela conta da conversa.
 *
 * O que está em jogo: o Chatwoot tem uma conta por projeto (1 = Neurotrading,
 * 2 = Verde das Cidades), e o número da conversa recomeça do 1 em cada conta. Se a
 * resposta fosse para a conta da configuração (a do espelho do WhatsApp, a 1), a
 * resposta da Olivia à conversa 5 do Verde cairia na conversa 5 de um cliente da
 * Neurotrading.
 *
 * (Danielle Gurgel — Neurotrading, 2026-12-07)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enviarMensagemChatwoot } from "./ponte-chatwoot.js";

/** Config como a de produção: a conta 1 é a do espelho do WhatsApp. */
const CFG = {
  integrations: {
    chatwoot: {
      enabled: true,
      baseUrl: "http://127.0.0.1:3000/",
      apiToken: "token-de-teste",
      accountId: 1,
      inboxId: 1,
    },
  },
};

describe("enviarMensagemChatwoot — conta da conversa", () => {
  const fetchFalso = vi.fn();

  beforeEach(() => {
    fetchFalso.mockReset();
    fetchFalso.mockResolvedValue(
      new Response(JSON.stringify({ id: 123 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchFalso);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("responde na conta de onde a conversa veio, não na conta da configuração", async () => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 2, conversationId: 5 },
      "Oi, eu sou a Olivia.",
      4,
    );
    expect(resultado).toEqual({ ok: true, messageId: 123 });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0][0]).toBe(
      "http://127.0.0.1:3000/api/v1/accounts/2/conversations/5/messages",
    );
  });

  it("a conversa da Neurotrading continua indo para a conta 1", async () => {
    await enviarMensagemChatwoot(CFG, { accountId: 1, conversationId: 5 }, "Oi", 2);
    expect(fetchFalso.mock.calls[0][0]).toBe(
      "http://127.0.0.1:3000/api/v1/accounts/1/conversations/5/messages",
    );
  });

  it("envia mesmo sem accountId na configuração: a conta vem da conversa", async () => {
    const semConta = {
      integrations: { chatwoot: { ...CFG.integrations.chatwoot, accountId: undefined } },
    };
    const resultado = await enviarMensagemChatwoot(
      semConta,
      { accountId: 2, conversationId: 5 },
      "Oi",
      4,
    );
    expect(resultado.ok).toBe(true);
  });

  it.each([0, -2, 1.5, Number.NaN])("conta inválida (%s) não chama o Chatwoot", async (conta) => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: conta, conversationId: 5 },
      "Oi",
      4,
    );
    expect(resultado).toEqual({ ok: false, error: "invalid_input" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("número de conversa inválido não chama o Chatwoot", async () => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 2, conversationId: 0 },
      "Oi",
      4,
    );
    expect(resultado).toEqual({ ok: false, error: "invalid_input" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
