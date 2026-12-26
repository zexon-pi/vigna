import { useEffect, useState } from 'react';
import { ArrowRight, Bot, LoaderCircle, RefreshCw, Send, Sparkles, WandSparkles } from 'lucide-react';
import type { Workflow } from '@automate/shared';
import { api } from '../api';

interface VignaAiPageProps {
  helpContext: string;
  onApplyWorkflow: (wf: Workflow) => void;
}

interface AiTurn {
  id: string;
  prompt: string;
  workflow?: Workflow;
  reply?: string;
  error?: string;
}

const EXAMPLES = [
  'Create a workflow to summarize emails and send to Telegram',
  'Every morning, check YouTube for new videos and post to Discord',
  'When a webhook arrives, filter important items and save to Notion',
];

export function VignaAiPage({ helpContext, onApplyWorkflow }: VignaAiPageProps) {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'generate' | 'ask'>('generate');
  const [models, setModels] = useState<Array<{ alias: string; name: string }>>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<AiTurn[]>([]);

  useEffect(() => {
    api
      .getAiStatus()
      .then((status) => {
        if (Array.isArray(status.models) && status.models.length > 0) {
          setModels(status.models.map((m) => ({ alias: m.alias, name: m.name })));
          setSelectedModel(status.defaultModel || status.models[0].alias);
        }
      })
      .catch(() => {});
  }, []);

  const runPrompt = async (text: string, runMode: 'generate' | 'ask') => {
    const clean = text.trim();
    if (!clean || loading) return;
    setLoading(true);
    const turnId = `turn-${Date.now()}`;
    try {
      if (runMode === 'generate') {
        const wf = await api.generateWorkflow(clean, selectedModel || undefined);
        setTurns((prev) => [
          ...prev,
          {
            id: turnId,
            prompt: clean,
            workflow: wf,
            reply: `Here's your workflow "${wf.name}"! I've generated a complete ${wf.nodes.length}-step automation flow.`,
          },
        ]);
      } else {
        const res = await api.askVignaSpecialAI(clean, helpContext, selectedModel || undefined);
        setTurns((prev) => [...prev, { id: turnId, prompt: clean, reply: res.reply }]);
      }
      setPrompt('');
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: turnId,
          prompt: clean,
          error: err instanceof Error ? err.message : String(err),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runPrompt(prompt, mode);
  };

  return (
    <div className="vigna-page vigna-ai-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Vigna Special AI</h1>
          <p className="vigna-page__subtitle">Your intelligent workflow copilot.</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="pulse-segmented">
            <button
              type="button"
              className={`pulse-segmented__btn ${mode === 'generate' ? 'is-active' : ''}`}
              onClick={() => setMode('generate')}
            >
              Build Flow
            </button>
            <button
              type="button"
              className={`pulse-segmented__btn ${mode === 'ask' ? 'is-active' : ''}`}
              onClick={() => setMode('ask')}
            >
              Ask Vigna
            </button>
          </div>

          {models.length > 0 && (
            <select
              className="field-input"
              style={{ width: 150, fontSize: 12, padding: '7px 10px' }}
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
            >
              {models.map((m) => (
                <option key={m.alias} value={m.alias}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Conversation Thread */}
      <div className="vigna-ai-thread">
        {turns.length === 0 && (
          <div className="vigna-ai-empty">
            <div className="vigna-ai-empty__icon">
              <Sparkles size={22} />
            </div>
            <h3>Describe what you want to automate</h3>
            <p>
              VIGNA Special AI will design triggers, AI steps, and integrations into a runnable workflow.
            </p>
            <div className="vigna-ai-examples">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  className="vigna-pill"
                  onClick={() => void runPrompt(ex, 'generate')}
                >
                  <WandSparkles size={12} style={{ marginRight: 6 }} />
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <div key={turn.id} className="vigna-ai-turn">
            <div className="vigna-ai-user-bubble">{turn.prompt}</div>

            <div className="vigna-ai-assistant-row">
              <div className="vigna-ai-avatar">
                <Bot size={18} />
              </div>
              <div className="vigna-ai-assistant-card">
                {turn.error ? (
                  <div className="vigna-error-banner" style={{ marginTop: 0 }}>
                    {turn.error}
                  </div>
                ) : (
                  <>
                    <p className="vigna-ai-assistant-text">{turn.reply}</p>
                    {turn.workflow && (
                      <>
                        <div className="vigna-ai-flow-preview">
                          {turn.workflow.nodes.map((node, idx) => (
                            <div key={node.id} className="vigna-ai-flow-step">
                              <div className="vigna-ai-flow-node">
                                <span>{node.data.label}</span>
                              </div>
                              {idx < turn.workflow!.nodes.length - 1 && (
                                <ArrowRight size={14} className="vigna-ai-flow-arrow" />
                              )}
                            </div>
                          ))}
                        </div>
                        <div className="vigna-ai-actions">
                          <button
                            type="button"
                            className="btn btn--primary"
                            onClick={() => onApplyWorkflow(turn.workflow!)}
                          >
                            Apply to Editor
                          </button>
                          <button
                            type="button"
                            className="vigna-btn-outline"
                            style={{ flex: '0 0 auto' }}
                            disabled={loading}
                            onClick={() => void runPrompt(turn.prompt, 'generate')}
                          >
                            <RefreshCw size={12} style={{ marginRight: 6 }} />
                            Regenerate
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ))}

        {loading && (
          <div className="vigna-ai-assistant-row">
            <div className="vigna-ai-avatar">
              <LoaderCircle size={18} className="spin" />
            </div>
            <div className="vigna-ai-assistant-card">
              <span style={{ fontSize: 13, color: '#8b948e' }}>Designing your workflow...</span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Prompt Bar */}
      <form className="vigna-ai-input-bar" onSubmit={(e) => handleSubmit(e)}>
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === 'generate'
              ? 'Ask anything about workflows or describe an automation...'
              : 'Ask Vigna Special AI a question about your current workflow...'
          }
          disabled={loading}
        />
        <button type="submit" className="btn btn--primary" disabled={loading || !prompt.trim()}>
          {loading ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />}
        </button>
      </form>
    </div>
  );
}
