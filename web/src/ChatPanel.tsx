import { useEffect, useRef, useState } from "react";
import type { ChatView } from "../../server/src/lobby";
import { CHAT_MAX_LENGTH, type ChatPermission } from "./tableSettings";
import "./chat.css";

export default function ChatPanel({ chat, permission, connected, onSend }: {
  chat: ChatView | null;
  permission: ChatPermission;
  connected: boolean;
  onSend: (text: string) => boolean;
}) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);

  function scrollToLatest() {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }

  useEffect(scrollToLatest, [chat]);

  if (permission === "none" || !chat) return null;
  return (
    <details className="chat-panel" onToggle={(event) => { if (event.currentTarget.open) scrollToLatest(); }}>
      <summary>チャット（{chat.messages.length}）</summary>
      <div className="chat-body">
        <div className="chat-messages" ref={list} role="log" aria-label="チャット履歴" aria-live="polite">
          {chat.messages.length === 0 && <p>まだ発言はありません。</p>}
          {chat.messages.map((message) => (
            <p key={message.id}><strong>{message.name}{message.role === "spectator" ? "（観客）" : ""}</strong><span>{message.text}</span></p>
          ))}
        </div>
        {permission === "send" ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() && connected && onSend(text)) setText("");
          }}>
            <label className="chat-input-label" htmlFor="chat-input">チャットを入力</label>
            <div className="chat-entry">
              <input id="chat-input" value={text} maxLength={CHAT_MAX_LENGTH} onChange={(event) => setText(event.target.value)} disabled={!connected} placeholder="メッセージ" />
              <button type="submit" disabled={!connected || !text.trim()}>送信</button>
            </div>
          </form>
        ) : <p className="chat-readonly">閲覧のみ</p>}
        {!connected && <p className="chat-readonly">再接続を待っています。</p>}
      </div>
    </details>
  );
}
