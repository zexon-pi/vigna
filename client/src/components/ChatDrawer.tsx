import { useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface ChatDrawerProps {
  workflowName: string;
  onSendMessage: (message: string) => Promise<string>;
  onClose: () => void;
}

export function ChatDrawer({ workflowName, onSendMessage, onClose }: ChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setSending(true);
    try {
      const reply = await onSendMessage(text);
      setMessages((prev) => [...prev, { role: 'assistant', text: reply }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Error: ${err instanceof Error ? err.message : String(err)}` },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="chat-drawer">
      <div className="chat-drawer__header">
        <div className="modal__title">
          <MessageSquare size={15} />
          <span>Chat · {workflowName}</span>
        </div>
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      <div className="chat-drawer__messages">
        {messages.length === 0 ? (
          <div className="panel-empty">
            Send a message below to trigger your workflow and see the AI reply live.
          </div>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className={`chat-bubble ${m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--bot'}`}
            >
              {m.text}
            </div>
          ))
        )}
      </div>

      <form className="chat-drawer__form" onSubmit={handleSend}>
        <input
          className="field-input"
          placeholder="Type a message..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn btn--primary" disabled={sending}>
          <Send size={13} />
        </button>
      </form>
    </div>
  );
}
