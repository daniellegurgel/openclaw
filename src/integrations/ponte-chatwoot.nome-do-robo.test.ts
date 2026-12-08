/**
 * Testes de quem assina as mensagens automáticas no Chatwoot.
 *
 * O que está em jogo: o OpenClaw usa o acesso da Danielle no Chatwoot. Até 08/12/2026,
 * tudo o que ele publicava saía com o nome dela — e na janela padrão do Chatwoot (a da
 * masterclass) o visitante lia "DANIELLE GURGEL" embaixo das respostas do Fellipe.
 * Agora cada caixa tem o seu robô (integrations.chatwoot.agentBotByInbox), e a mensagem
 * vai com sender_type "AgentBot" + sender_id, que o Chatwoot aceita com o mesmo acesso.
 *
 * Ponto delicado: se o robô não for da conta da conversa, o Chatwoot não dá erro —
 * põe o nome da dona do acesso. Por isso a resposta é conferida e vira aviso no log.
 *
 * (Danielle Gurgel — Neurotrading, 2026-12-08)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateConfigObject } from "../config/validation.js";
import {
  enviarMensagemChatwoot,
  espelharMensagemEntrada,
  espelharMensagemSaida,
} from "./ponte-chatwoot.js";

// O aviso no log é o único sinal de que o Chatwoot trocou o autor: por isso o log é
// capturado aqui, e não silenciado. (vi.mock é içado para antes dos imports.)
const logFalso = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../logging/subsystem.js", () => ({ createSubsystemLogger: () => logFalso }));

/** Config como a de produção: caixa 1 = WhatsApp, 2 = masterclass, 4 = Verde. */
const CHATWOOT = {
  enabled: true,
  baseUrl: "http://127.0.0.1:3000",
  apiToken: "token-de-teste",
  accountId: 1,
  inboxId: 1,
  agentBotByInbox: { "1": 1, "2": 1, "4": 3 },
};
const CFG = { integrations: { chatwoot: CHATWOOT } };

/** Resposta JSON nova a cada chamada (o corpo de um Response só pode ser lido uma vez). */
function respostaJson(corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/** Mensagem criada, como o Chatwoot devolve: o autor vem em sender.type. */
function mensagemCriada(tipoDoAutor: "agent_bot" | "user"): Response {
  return respostaJson({ id: 77, sender: { id: 3, type: tipoDoAutor } });
}

/** Corpo JSON enviado na chamada de número `indice` ao fetch falso. */
function corpoEnviado(
  fetchFalso: ReturnType<typeof vi.fn>,
  indice: number,
): Record<string, unknown> {
  const init = fetchFalso.mock.calls[indice][1] as RequestInit;
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

describe("enviarMensagemChatwoot — a resposta sai com o nome do robô da caixa", () => {
  const fetchFalso = vi.fn();

  beforeEach(() => {
    fetchFalso.mockReset();
    fetchFalso.mockImplementation(async () => mensagemCriada("agent_bot"));
    vi.stubGlobal("fetch", fetchFalso);
    logFalso.warn.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caixa do Verde (4): assina como o robô 3 (Olivia), na conta 2", async () => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 2, conversationId: 5 },
      "Oi, eu sou a Olivia.",
      4,
    );
    expect(resultado).toEqual({ ok: true, messageId: 77 });
    expect(fetchFalso.mock.calls[0][0]).toBe(
      "http://127.0.0.1:3000/api/v1/accounts/2/conversations/5/messages",
    );
    expect(corpoEnviado(fetchFalso, 0)).toEqual({
      content: "Oi, eu sou a Olivia.",
      message_type: "outgoing",
      content_type: "text",
      sender_type: "AgentBot",
      sender_id: 3,
    });
    expect(logFalso.warn).not.toHaveBeenCalled();
  });

  it("caixa da masterclass (2): assina como o robô 1 (Fellipe)", async () => {
    await enviarMensagemChatwoot(CFG, { accountId: 1, conversationId: 9 }, "Oi", 2);
    expect(corpoEnviado(fetchFalso, 0)).toMatchObject({ sender_type: "AgentBot", sender_id: 1 });
  });

  it("caixa fora da lista: envia mesmo assim, sem robô, e avisa no log", async () => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 1, conversationId: 9 },
      "Oi",
      99,
    );
    expect(resultado.ok).toBe(true);
    const corpo = corpoEnviado(fetchFalso, 0);
    expect(corpo).not.toHaveProperty("sender_type");
    expect(corpo).not.toHaveProperty("sender_id");
    expect(logFalso.warn).toHaveBeenCalledWith(expect.stringContaining("caixa 99 sem robô"));
  });

  it("mensagem sem caixa: envia sem robô e avisa no log", async () => {
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 1, conversationId: 9 },
      "Oi",
      undefined,
    );
    expect(resultado.ok).toBe(true);
    expect(corpoEnviado(fetchFalso, 0)).not.toHaveProperty("sender_type");
    expect(logFalso.warn).toHaveBeenCalledWith(expect.stringContaining("caixa ? sem robô"));
  });

  it("sem a lista na configuração: comportamento de antes (sem robô), com aviso", async () => {
    const semLista = { integrations: { chatwoot: { ...CHATWOOT, agentBotByInbox: undefined } } };
    const resultado = await enviarMensagemChatwoot(
      semLista,
      { accountId: 2, conversationId: 5 },
      "Oi",
      4,
    );
    expect(resultado.ok).toBe(true);
    expect(corpoEnviado(fetchFalso, 0)).not.toHaveProperty("sender_type");
    expect(logFalso.warn).toHaveBeenCalledWith(expect.stringContaining("caixa 4 sem robô"));
  });

  it("o Chatwoot troca o autor em silêncio (robô de outra conta): avisa no log", async () => {
    fetchFalso.mockImplementation(async () => mensagemCriada("user"));
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 2, conversationId: 5 },
      "Oi",
      4,
    );
    // A mensagem foi publicada: o visitante recebeu. O problema é só o nome.
    expect(resultado).toEqual({ ok: true, messageId: 77 });
    expect(logFalso.warn).toHaveBeenCalledWith(
      expect.stringContaining("não aceitou o robô 3 como autor"),
    );
  });

  it("falha HTTP continua classificada como antes", async () => {
    fetchFalso.mockImplementation(async () => new Response("nope", { status: 404 }));
    const resultado = await enviarMensagemChatwoot(
      CFG,
      { accountId: 2, conversationId: 5 },
      "Oi",
      4,
    );
    expect(resultado).toEqual({ ok: false, error: "http" });
  });
});

describe("espelho do WhatsApp — a cópia da resposta sai com o nome do robô", () => {
  const fetchFalso = vi.fn();

  /**
   * Chatwoot falso para o espelho: o contato e a conversa aberta já existem na caixa 1.
   * Cada teste usa um telefone diferente, porque a ponte guarda contato e conversa em
   * cache por telefone.
   */
  function chatwootComConversaAberta(telefone: string) {
    fetchFalso.mockImplementation(async (url: string, init?: RequestInit) => {
      const metodo = init?.method ?? "GET";
      if (url.includes("/contacts/search")) {
        return respostaJson({
          payload: [{ id: 50, name: "Cliente", phone_number: `+${telefone}` }],
        });
      }
      if (url.endsWith("/contacts/50/conversations")) {
        return respostaJson({ payload: [{ id: 600, inbox_id: 1, status: "open" }] });
      }
      if (metodo === "POST" && url.endsWith("/conversations/600/messages")) {
        return mensagemCriada("agent_bot");
      }
      return new Response("rota inesperada no teste", { status: 500 });
    });
  }

  /** A chamada que publica a mensagem na conversa (o espelho é fire-and-forget). */
  async function esperarPublicacao(): Promise<Record<string, unknown>> {
    await vi.waitFor(() => {
      const publicou = fetchFalso.mock.calls.some(([url]) =>
        String(url).endsWith("/conversations/600/messages"),
      );
      expect(publicou).toBe(true);
    });
    const indice = fetchFalso.mock.calls.findIndex(([url]) =>
      String(url).endsWith("/conversations/600/messages"),
    );
    return corpoEnviado(fetchFalso, indice);
  }

  beforeEach(() => {
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
    logFalso.warn.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resposta do bot no WhatsApp: cópia assinada pelo robô da caixa 1 (Fellipe)", async () => {
    chatwootComConversaAberta("5584999990001");
    espelharMensagemSaida(CFG, "5584999990001", "Bom dia! Aqui é o Fellipe.");
    expect(await esperarPublicacao()).toEqual({
      content: "Bom dia! Aqui é o Fellipe.",
      message_type: "outgoing",
      content_type: "text",
      sender_type: "AgentBot",
      sender_id: 1,
    });
  });

  it("mensagem do cliente continua sendo do cliente (sem robô)", async () => {
    chatwootComConversaAberta("5584999990002");
    espelharMensagemEntrada(CFG, "5584999990002", "Quero saber do curso", "Cliente");
    const corpo = await esperarPublicacao();
    expect(corpo).toMatchObject({ message_type: "incoming" });
    expect(corpo).not.toHaveProperty("sender_type");
    expect(corpo).not.toHaveProperty("sender_id");
  });
});

describe("configuração — integrations.chatwoot.agentBotByInbox", () => {
  function validar(agentBotByInbox: unknown) {
    return validateConfigObject({
      integrations: { chatwoot: { ...CHATWOOT, agentBotByInbox } },
    });
  }

  it("aceita a lista de produção", () => {
    expect(validar({ "1": 1, "2": 1, "4": 3 }).ok).toBe(true);
  });

  it.each([
    ["caixa com zero à esquerda (nunca casaria)", { "04": 3 }],
    ["caixa que não é número", { verde: 3 }],
    ["robô zero", { "4": 0 }],
    ["robô quebrado", { "4": 1.5 }],
    ["robô como texto", { "4": "3" }],
  ])("recusa %s", (_caso, lista) => {
    expect(validar(lista).ok).toBe(false);
  });
});
