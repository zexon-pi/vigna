import { useEffect, useState } from 'react';
import { Check, Lightbulb, LoaderCircle, ShieldCheck, Sparkles, WandSparkles, Wrench, X } from 'lucide-react';
import type { Workflow } from '@automate/shared';
import { api } from '../api';

export type CopilotMode = 'validate' | 'fix' | 'tips' | 'modify';

interface AiCopilotModalProps {
  mode: CopilotMode;
  workflowId: string;
  workflowName: string;
  executionId?: string;
  onProcessingChange: (processing: boolean) => void;
  onApplyFix: (fixed: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onClose: () => void;
}

const TITLES: Record<CopilotMode, string> = {
  validate: 'AI Workflow Validation',
  fix: 'AI Auto-Fix',
  tips: 'AI Improvement Tips',
  modify: 'Modify Workflow with AI',
};

const MODIFY_EXAMPLES = [
  'Add a Slack notification at the end',
  'Add a filter before sending',
  'Add a human approval checkpoint',
];

export function AiCopilotModal({
  mode,
  workflowId,
  workflowName,
  executionId,
  onProcessingChange,
  onApplyFix,
  onClose,
}: AiCopilotModalProps) {
  const [loading, setLoading] = useState(mode !== 'modify');
  const [applying, setApplying] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [reply, setReply] = useState('');
  const [fixedWorkflow, setFixedWorkflow] = useState<Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    onProcessingChange(loading);
    return () => onProcessingChange(false);
  }, [loading, onProcessingChange]);

  useEffect(() => {
    if (mode === 'modify') {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError('');
    setReply('');
    setFixedWorkflow(null);

    const run = async () => {
      try {
        if (mode === 'validate') {
          const res = await api.validateWorkflow(workflowId);
          if (active) setReply(res.reply);
        } else if (mode === 'fix') {
          const res = await api.fixWorkflow(workflowId, executionId);
          if (active) {
            setReply(res.reply);
            if (res.fixedWorkflow) setFixedWorkflow(res.fixedWorkflow);
          }
        } else {
          const res = await api.getWorkflowTips(workflowId);
          if (active) setReply(res.reply);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [mode, workflowId, executionId]);

  const handleModifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim() || loading) return;
    setLoading(true);
    setError('');
    setReply('');
    setFixedWorkflow(null);
    try {
      const res = await api.modifyWorkflow(workflowId, instruction.trim());
      setFixedWorkflow(res.modifiedWorkflow);
      setReply(
        `${res.usedAi ? 'AI' : 'Smart modifier'} prepared ${res.modifiedWorkflow.nodes.length} node(s) and ${res.modifiedWorkflow.edges.length} connection(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const icon =
    mode === 'validate' ? (
      <ShieldCheck size={17} />
    ) : mode === 'fix' ? (
      <Wrench size={17} />
    ) : mode === 'modify' ? (
      <WandSparkles size={17} />
    ) : (
      <Lightbulb size={17} />
    );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            {icon}
            <span>
              {TITLES[mode]} — {workflowName}
            </span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          {mode === 'modify' && (
            <form className="plugin-form" onSubmit={handleModifySubmit} style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label" htmlFor="modify-instruction">
                  Describe the change you want to make
                </label>
                <textarea
                  id="modify-instruction"
                  autoFocus
                  className="field-textarea"
                  rows={3}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="e.g. Add a filter step and send alerts to Slack"
                />
              </div>
              <div className="preset-row">
                {MODIFY_EXAMPLES.map((ex) => (
                  <button key={ex} type="button" className="chip" onClick={() => setInstruction(ex)}>
                    {ex}
                  </button>
                ))}
              </div>
              <div className="kv-footer">
                <span className="cred-row__meta">Preserves existing steps unless changed.</span>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={loading || !instruction.trim()}
                >
                  <WandSparkles size={14} />
                  {loading ? 'Updating…' : 'Preview Changes'}
                </button>
              </div>
            </form>
          )}

          {loading && mode !== 'modify' && (
            <div className="panel-empty" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <LoaderCircle size={16} className="spin" />
              <span>Vigna Special AI is analyzing your workflow…</span>
            </div>
          )}

          {error && <div className="error-banner">{error}</div>}

          {!loading && !error && reply && (
            <div className="vigna-ai-help-reply" style={{ maxHeight: 320, overflowY: 'auto' }}>
              {fixedWorkflow && mode === 'fix'
                ? `Suggested fix ready with ${fixedWorkflow.nodes.length} node(s) and ${fixedWorkflow.edges.length} connection(s).`
                : reply}
            </div>
          )}

          {!loading && fixedWorkflow && (
            <div className="kv-footer" style={{ marginTop: 12 }}>
              <span className="cred-row__meta">
                Apply the updated nodes &amp; connections to your canvas (supports Undo).
              </span>
              <button
                type="button"
                className="btn btn--primary"
                disabled={applying}
                onClick={async () => {
                  setApplying(true);
                  try {
                    await onApplyFix(fixedWorkflow);
                    onClose();
                  } finally {
                    setApplying(false);
                  }
                }}
              >
                <Check size={14} />
                {applying ? 'Applying…' : mode === 'modify' ? 'Apply Changes' : 'Apply Fix to Workflow'}
              </button>
            </div>
          )}

          {!loading && !fixedWorkflow && mode !== 'modify' && (
            <div className="kv-footer" style={{ marginTop: 12 }}>
              <span className="cred-row__meta">
                <Sparkles size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Powered by VIGNA Special AI
              </span>
              <button type="button" className="btn btn--ghost" onClick={onClose}>
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
