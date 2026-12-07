/**
 * Testes de resolveCronSession com o pedido de continuar a conversa.
 *
 * O caso de negócio (Danielle Gurgel — Neurotrading, 07/12/2026): no chat do site, a agente
 * esquecia a mensagem anterior a cada resposta, porque este executor sempre abria uma sessão
 * nova. Agora o canal do chat pede para continuar, até o prazo da regra de sessão sem mensagem
 * (`session.resetByChannel.<canal>` se houver; senão o `session.reset` geral — no servidor,
 * 1 ano, porque a Dani não quer que o Fellipe esqueça). Tarefas agendadas não pedem e
 * continuam isoladas.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../../config/config.js";
import { clearSessionStoreCacheForTest, type SessionEntry } from "../../config/sessions.js";
import { resolveCronSession } from "./session.js";

const CHAVE = "agent:olivia:chatwoot-2-conv-487";
const UM_DIA_MS = 24 * 60 * 60 * 1000;
const AGORA = Date.UTC(2026, 11, 7, 12, 0, 0);

let pasta: string;
let arquivoDoStore: string;

function gravarStore(store: Record<string, SessionEntry>) {
  fs.writeFileSync(arquivoDoStore, JSON.stringify(store));
  clearSessionStoreCacheForTest();
}

function configuracao(session: OpenClawConfig["session"] = {}): OpenClawConfig {
  return { session: { store: arquivoDoStore, ...session } } as OpenClawConfig;
}

// Regra geral como no servidor (1 ano sem mensagem) e, de exemplo, um prazo próprio de 7 dias
// para o canal do chat — para provar que o prazo do canal, quando existe, vence o geral.
const SESSAO_DO_SERVIDOR = {
  reset: { mode: "idle" as const, idleMinutes: 525_600 },
  resetByChannel: { chatwoot: { mode: "idle" as const, idleMinutes: 10_080 } },
};

function sessaoAnterior(atualizadaHa: number): SessionEntry {
  return {
    sessionId: "sessao-anterior",
    updatedAt: AGORA - atualizadaHa,
    systemSent: true,
    model: "gpt-5-mini",
    totalTokens: 1234,
  };
}

beforeEach(() => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), "openclaw-cron-sessao-"));
  arquivoDoStore = path.join(pasta, "sessions.json");
});

afterEach(() => {
  fs.rmSync(pasta, { recursive: true, force: true });
  clearSessionStoreCacheForTest();
});

describe("resolveCronSession — continuar a conversa", () => {
  it("sem o pedido, abre sessão nova mesmo havendo uma anterior (tarefas agendadas não mudam)", () => {
    gravarStore({ [CHAVE]: sessaoAnterior(60_000) });
    const r = resolveCronSession({
      cfg: configuracao(SESSAO_DO_SERVIDOR),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
    });
    expect(r.isNewSession).toBe(true);
    expect(r.sessionEntry.sessionId).not.toBe("sessao-anterior");
    expect(r.systemSent).toBe(false);
  });

  it("com o pedido e dentro do prazo, continua a mesma sessão (a agente lembra)", () => {
    gravarStore({ [CHAVE]: sessaoAnterior(60_000) });
    const r = resolveCronSession({
      cfg: configuracao(SESSAO_DO_SERVIDOR),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
      continueSession: { channel: "chatwoot" },
    });
    expect(r.isNewSession).toBe(false);
    expect(r.sessionEntry.sessionId).toBe("sessao-anterior");
    expect(r.sessionEntry.updatedAt).toBe(AGORA);
    expect(r.sessionEntry.totalTokens).toBe(1234);
    expect(r.systemSent).toBe(true);
  });

  it("com o pedido, passados os 7 dias do chat sem mensagem, abre sessão nova (a agente esquece)", () => {
    gravarStore({ [CHAVE]: sessaoAnterior(8 * UM_DIA_MS) });
    const r = resolveCronSession({
      cfg: configuracao(SESSAO_DO_SERVIDOR),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
      continueSession: { channel: "chatwoot" },
    });
    expect(r.isNewSession).toBe(true);
    expect(r.sessionEntry.sessionId).not.toBe("sessao-anterior");
  });

  it("o prazo do chat não vale para outro canal: lá vale a regra geral", () => {
    gravarStore({ [CHAVE]: sessaoAnterior(8 * UM_DIA_MS) });
    const r = resolveCronSession({
      cfg: configuracao(SESSAO_DO_SERVIDOR),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
      continueSession: { channel: "outro-canal" },
    });
    expect(r.isNewSession).toBe(false);
    expect(r.sessionEntry.sessionId).toBe("sessao-anterior");
  });

  it("sem prazo próprio do chat, vale a regra geral: 30 dias depois continua (o Fellipe não esquece)", () => {
    gravarStore({ [CHAVE]: sessaoAnterior(30 * UM_DIA_MS) });
    const r = resolveCronSession({
      cfg: configuracao({ reset: SESSAO_DO_SERVIDOR.reset }),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "fellipe",
      continueSession: { channel: "chatwoot" },
    });
    expect(r.isNewSession).toBe(false);
    expect(r.sessionEntry.sessionId).toBe("sessao-anterior");
  });

  it("com o pedido e sem conversa anterior, abre sessão nova", () => {
    gravarStore({});
    const r = resolveCronSession({
      cfg: configuracao(SESSAO_DO_SERVIDOR),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
      continueSession: { channel: "chatwoot" },
    });
    expect(r.isNewSession).toBe(true);
    expect(r.systemSent).toBe(false);
  });

  it("com o pedido e sem regra nenhuma configurada, vale o padrão do OpenClaw (troca diária às 4h)", () => {
    // Atualizada antes das 4h de hoje (no fuso da máquina): pelo padrão diário, já venceu.
    const quatroDaManha = new Date(AGORA);
    quatroDaManha.setHours(4, 0, 0, 0);
    const antesDasQuatro =
      AGORA >= quatroDaManha.getTime() ? quatroDaManha.getTime() - 60_000 : AGORA - UM_DIA_MS;
    gravarStore({ [CHAVE]: { ...sessaoAnterior(0), updatedAt: antesDasQuatro } });
    const r = resolveCronSession({
      cfg: configuracao(),
      sessionKey: CHAVE,
      nowMs: AGORA,
      agentId: "olivia",
      continueSession: { channel: "chatwoot" },
    });
    expect(r.isNewSession).toBe(true);
  });
});
