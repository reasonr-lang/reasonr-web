// The assistant's chat on the web (compiler plan 0045, T4): a button in
// the corner opens it; the answers link the instructions, and a command
// the assistant proposes runs once the user confirms it. The labels are
// the UI tests' (assistant:open, assistant:input, assistant:send,
// assistant:confirm, assistant:cancel).
import { useState } from "react";
import { tourEvent, useAssistant, useT, type Api, type Tour } from "@reasonr/core";

export function AssistantChat({ api, tours }: { api: Api; tours?: Tour[] }) {
  const t = useT();
  const chat = useAssistant(api, tours);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const send = () => {
    const q = text;
    setText("");
    void chat.send(q);
  };
  if (!open) {
    return (
      <button data-rr="assistant:open" onClick={() => setOpen(true)} aria-label={t("assistant")}
        style={{ position: "fixed", right: 20, bottom: 20, zIndex: 1000, borderRadius: 24, padding: "10px 16px", border: "none",
          background: "#1677ff", color: "#fff", boxShadow: "0 2px 8px rgba(0,0,0,.2)", cursor: "pointer" }}>
        {t("assistant")}
      </button>
    );
  }
  return (
    <section data-rr="assistant" aria-label={t("assistant")}
      style={{ position: "fixed", right: 20, bottom: 20, zIndex: 1000, width: 360, maxHeight: "70vh", display: "flex", flexDirection: "column",
        background: "#fff", borderRadius: 12, boxShadow: "0 4px 20px rgba(0,0,0,.2)", overflow: "hidden" }}>
      <header style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", borderBottom: "1px solid #eee", fontWeight: 600 }}>
        {t("assistant")}
        <button data-rr="assistant:close" onClick={() => setOpen(false)} aria-label="close" style={{ border: "none", background: "none", cursor: "pointer" }}>×</button>
      </header>
      <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        {chat.entries.map((e, i) => (
          <div key={i} data-rr={e.role === "user" ? "assistant:asked" : "assistant:reply"}
            style={{ alignSelf: e.role === "user" ? "flex-end" : "flex-start", maxWidth: "85%", whiteSpace: "pre-wrap",
              background: e.role === "user" ? "#e6f4ff" : "#f5f5f5", borderRadius: 10, padding: "8px 10px" }}>
            {e.text}
            {e.links?.map((l) => (
              <div key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer" data-rr="assistant:link">{l.title}</a></div>
            ))}
            {e.tours?.map((tr) => (
              <div key={tr.name}><button data-rr={"assistant:tour:" + tr.name} onClick={() => { setOpen(false); dispatchEvent(new CustomEvent(tourEvent, { detail: { name: tr.name } })); }}>
                ▶ {tr.title}</button></div>
            ))}
            {e.proposal && !e.answered && (
              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                <button data-rr="assistant:confirm" disabled={chat.busy} onClick={() => void chat.confirm(e.proposal!.id)}>{t("confirm")}: {e.proposal.title}</button>
                <button data-rr="assistant:cancel" disabled={chat.busy} onClick={() => void chat.cancel(e.proposal!.id)}>{t("cancel")}</button>
              </div>
            )}
          </div>
        ))}
        {chat.busy && <div style={{ color: "#888" }}>…</div>}
      </div>
      <form onSubmit={(ev) => { ev.preventDefault(); send(); }} style={{ display: "flex", gap: 6, padding: 10, borderTop: "1px solid #eee" }}>
        <input data-rr="assistant:input" value={text} onChange={(ev) => setText(ev.target.value)} placeholder={t("askAssistant")}
          style={{ flex: 1, padding: "6px 8px", border: "1px solid #ddd", borderRadius: 6 }} />
        <button data-rr="assistant:send" type="submit" disabled={chat.busy || !text.trim()}>{t("send")}</button>
      </form>
    </section>
  );
}
