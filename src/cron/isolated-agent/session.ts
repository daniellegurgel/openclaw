import crypto from "node:crypto";
import type { OpenClawConfig } from "../../config/config.js";
import {
  evaluateSessionFreshness,
  loadSessionStore,
  resolveChannelResetConfig,
  resolveSessionResetPolicy,
  resolveSessionResetType,
  resolveStorePath,
  type SessionEntry,
} from "../../config/sessions.js";

/**
 * Pedido para CONTINUAR a conversa da mesma chave em vez de abrir uma nova.
 *
 * Por que existe (Danielle Gurgel — Neurotrading, 07/12/2026): o canal do chat do site
 * (Chatwoot) usa este executor, que nasceu para tarefas agendadas e por isso sempre abre uma
 * sessão nova. No chat isso fazia a agente esquecer a mensagem anterior a cada resposta: o
 * visitante dizia "sim" e ela cumprimentava de novo. Tarefas agendadas e ganchos não passam
 * este pedido e continuam isolados como antes.
 *
 * `channel` diz qual regra de prazo vale (`session.resetByChannel.<channel>` no
 * openclaw.json). Sem regra para o canal, vale a regra geral de sessão — a mesma do WhatsApp.
 */
export type ContinueSessionRequest = { channel: string };

export function resolveCronSession(params: {
  cfg: OpenClawConfig;
  sessionKey: string;
  nowMs: number;
  agentId: string;
  continueSession?: ContinueSessionRequest;
}) {
  const sessionCfg = params.cfg.session;
  const storePath = resolveStorePath(sessionCfg?.store, {
    agentId: params.agentId,
  });
  const store = loadSessionStore(storePath);
  const entry = store[params.sessionKey];

  // Continuar só se a conversa anterior ainda vale pelo prazo do canal. Passado o prazo sem
  // mensagem, abre uma sessão nova: a agente esquece, como pedido para o chat do site.
  if (params.continueSession && entry) {
    const policy = resolveSessionResetPolicy({
      sessionCfg,
      resetType: resolveSessionResetType({ sessionKey: params.sessionKey }),
      resetOverride: resolveChannelResetConfig({
        sessionCfg,
        channel: params.continueSession.channel,
      }),
    });
    const { fresh } = evaluateSessionFreshness({
      updatedAt: entry.updatedAt,
      now: params.nowMs,
      policy,
    });
    if (fresh) {
      const systemSent = entry.systemSent === true;
      const sessionEntry: SessionEntry = { ...entry, updatedAt: params.nowMs };
      return { storePath, store, sessionEntry, systemSent, isNewSession: false };
    }
  }

  const sessionId = crypto.randomUUID();
  const systemSent = false;
  const sessionEntry: SessionEntry = {
    sessionId,
    updatedAt: params.nowMs,
    systemSent,
    thinkingLevel: entry?.thinkingLevel,
    verboseLevel: entry?.verboseLevel,
    model: entry?.model,
    contextTokens: entry?.contextTokens,
    sendPolicy: entry?.sendPolicy,
    lastChannel: entry?.lastChannel,
    lastTo: entry?.lastTo,
    lastAccountId: entry?.lastAccountId,
    skillsSnapshot: entry?.skillsSnapshot,
  };
  return { storePath, store, sessionEntry, systemSent, isNewSession: true };
}
