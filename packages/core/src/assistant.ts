// The conversation with the apps' assistant (compiler plan 0045, T4), the
// same on the web and on the phone: the messages, the instructions each
// answer links, the command proposed, its confirmation or cancellation.
// The shells draw it.
import { useCallback, useState } from "react";
import type { Api, AssistantMessage, AssistantProposal } from "./api";

/** A message shown: an answer with its links and its proposal. */
export interface ChatEntry extends AssistantMessage {
  links?: { title: string; url: string }[];
  proposal?: AssistantProposal;
  /** The proposal was answered: it runs no more. */
  answered?: boolean;
}

export interface AssistantChat {
  entries: ChatEntry[];
  busy: boolean;
  send(text: string): Promise<void>;
  confirm(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
}

/** useAssistant keeps a conversation with the assistant through api. */
export function useAssistant(api: Api): AssistantChat {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const answer = useCallback(async (ask: () => Promise<ChatEntry>, before?: (e: ChatEntry[]) => ChatEntry[]) => {
    setBusy(true);
    if (before) setEntries(before);
    try {
      const e = await ask();
      setEntries((old) => [...old, e]);
    } catch (err) {
      setEntries((old) => [...old, { role: "assistant", text: "The assistant cannot answer now: " + String((err as Error).message ?? err) }]);
    } finally {
      setBusy(false);
    }
  }, []);
  const send = useCallback(async (text: string) => {
    if (!text.trim()) return;
    const mine: ChatEntry = { role: "user", text };
    const history = [...entries, mine].map(({ role, text: t }) => ({ role, text: t }));
    await answer(async () => {
      const r = await api.assistant({ messages: history });
      return { role: "assistant", text: r.reply, links: r.links, proposal: r.proposal };
    }, (old) => [...old, mine]);
  }, [api, entries, answer]);
  const settle = (id: string) => (old: ChatEntry[]) => old.map((e) => (e.proposal?.id === id ? { ...e, answered: true } : e));
  const confirm = useCallback(async (id: string) => {
    await answer(async () => ({ role: "assistant", text: (await api.assistant({ confirm: id })).reply }), settle(id));
  }, [api, answer]);
  const cancel = useCallback(async (id: string) => {
    await answer(async () => ({ role: "assistant", text: (await api.assistant({ cancel: id })).reply }), settle(id));
  }, [api, answer]);
  return { entries, busy, send, confirm, cancel };
}
