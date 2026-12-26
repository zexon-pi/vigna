import { useEffect, useState } from 'react';
import { LoaderCircle, Sparkles, WandSparkles, X } from 'lucide-react';
import { api } from '../api';

interface GenerateModalProps {
  onGenerate: (prompt: string, model?: string) => Promise<void>;
  onProcessingChange: (processing: boolean) => void;
  helpContext: string;
  onClose: () => void;
}

const EXAMPLES = [
  'Every morning, check for new orders and send me a summary',
  'When a webhook arrives, filter important items and notify my team',
  'Every hour, fetch new records and save them to a file',
];

export function GenerateModal({ onGenerate, onProcessingChange, helpContext, onClose }: GenerateModalProps) {
  const [prompt, setPrompt] = useState('');
  const [models, setModels] = useState<Array<{ alias: string; name: string }>>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [improving, setImproving] = useState(false);
  const [askingHelp, setAskingHelp] = useState(false);
  const [error, setError] = useState('');
  const [helpReply, setHelpReply] = useState('');

  useEffect(() => {
    onProcessingChange(loading || improving || askingHelp);
    return () => onProcessingChange(false);
  }, [loading, improving, askingHelp, onProcessingChange]);

  useEffect(() => {
    let active = true;
    api
      .getAiStatus()
      .then((status) => {
        if (!active) return;
        if (Array.isArray(status.models) && status.models.length > 0) {
          setModels(status.models.map((m) => ({ alias: m.alias, name: m.name })));
          setSelectedModel(status.defaultModel || status.models[0].alias);
        }
      })
      .catch(() => {
        // Optional metadata — modal works identically without it
      });
    return () => {
      active = false;
    };
  }, []);

  const activeModel = selectedModel || undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading || improving || askingHelp) return;
    setLoading(true);
    setError('');
    try {
      await onGenerate(prompt.trim(), activeModel);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleImprove = async () => {
    if (!prompt.trim() || loading || improving || askingHelp) return;
    setImproving(true);
    setError('');
    try {
      const result = await api.askVignaSpecialAI(
        `Rewrite only the user's rough automation request as one clear, specific instruction. Preserve its intent and all named services. Do not add a plugin, workflow, or detail from the currently open workflow unless the user mentioned it. If a service is not named, do not invent one. Return only the improved request, without an introduction:\n\n${prompt.trim()}`,
        undefined,
        activeModel
      );
      if (!result.reply.trim()) throw new Error('Vigna Special AI returned an empty suggestion. Try again.');
      setPrompt(result.reply.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImproving(false);
    }
  };

  const handleAskForHelp = async () => {
    if (!prompt.trim() || loading || improving || askingHelp) return;
    setAskingHelp(true);
    setError('');
    setHelpReply('');
    try {
      const result = await api.askVignaSpecialAI(prompt.trim(), helpContext, activeModel);
      setHelpReply(result.reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAskingHelp(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <Sparkles size={18} />
            <span>Vigna Special AI</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          <p className="generate-intro">Describe what starts the workflow and what you want to happen. VIGNA will choose matching steps for you to review.</p>
          <form className="plugin-form" onSubmit={handleSubmit}>
            <div>
              <div className="generate-prompt-label">
                <label className="field-label" htmlFor="workflow-prompt">What do you want Vigna to automate?</label>
                <button
                  type="button"
                  className="btn btn--ghost generate-improve"
                  onClick={handleImprove}
                  disabled={!prompt.trim() || loading || improving || askingHelp}
                >
                  {improving ? <LoaderCircle size={14} className="spin" /> : <WandSparkles size={14} />}
                  {improving ? 'Improving…' : 'Improve request'}
                </button>
              </div>
              <textarea
                id="workflow-prompt"
                autoFocus
                className="field-textarea"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. Each morning, check for new orders and send me a summary"
              />
            </div>

            {models.length > 1 && (
              <div>
                <label className="field-label" htmlFor="vigna-ai-mode">AI Mode</label>
                <select
                  id="vigna-ai-mode"
                  className="field-input"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                >
                  {models.map((m) => (
                    <option key={m.alias} value={m.alias}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="preset-row">
              {EXAMPLES.map((example) => (
                <button key={example} type="button" className="chip" onClick={() => setPrompt(example)}>
                  {example}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn btn--ghost vigna-ai-help-button"
              onClick={() => void handleAskForHelp()}
              disabled={!prompt.trim() || loading || improving || askingHelp}
            >
              {askingHelp ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
              {askingHelp ? 'Vigna is thinking…' : 'Ask Vigna to help connect nodes or fix an error'}
            </button>

            {helpReply && <div className="vigna-ai-help-reply">{helpReply}</div>}
            {error && <div className="error-banner">{error}</div>}

            <div className="kv-footer">
              <span className="cred-row__meta">Vigna Special AI can build, explain, and troubleshoot automations.</span>
              <button type="submit" className="btn btn--primary" disabled={!prompt.trim() || loading || improving || askingHelp}>
                {loading ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
                {loading ? 'Creating…' : 'Create workflow'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
