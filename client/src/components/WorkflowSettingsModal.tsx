import { useState } from 'react';
import { Folder, Save, ShieldAlert, X } from 'lucide-react';
import type { Workflow } from '@automate/shared';

interface WorkflowSettingsModalProps {
  workflow: Workflow;
  allWorkflows: Workflow[];
  onSave: (patch: { folder?: string; errorWorkflowId?: string; description?: string }) => Promise<void>;
  onClose: () => void;
}

export function WorkflowSettingsModal({
  workflow,
  allWorkflows,
  onSave,
  onClose,
}: WorkflowSettingsModalProps) {
  const [folder, setFolder] = useState(workflow.folder ?? '');
  const [errorWorkflowId, setErrorWorkflowId] = useState(workflow.errorWorkflowId ?? '');
  const [description, setDescription] = useState(workflow.description ?? '');
  const [saving, setSaving] = useState(false);

  const otherWorkflows = allWorkflows.filter((w) => w.id !== workflow.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        folder: folder.trim() || undefined,
        errorWorkflowId: errorWorkflowId || undefined,
        description: description.trim() || undefined,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <Folder size={17} />
            <span>Workflow Settings — {workflow.name}</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          <form className="plugin-form" onSubmit={handleSubmit}>
            <div>
              <label className="field-label" htmlFor="wf-folder">
                Folder
              </label>
              <input
                id="wf-folder"
                className="field-input"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                placeholder="e.g. Support, Marketing, Billing"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="wf-error-handler">
                <ShieldAlert size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                On-Error Alert Workflow
              </label>
              <select
                id="wf-error-handler"
                className="field-input"
                value={errorWorkflowId}
                onChange={(e) => setErrorWorkflowId(e.target.value)}
              >
                <option value="">None (no automatic error workflow)</option>
                {otherWorkflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="wf-description">
                Description
              </label>
              <textarea
                id="wf-description"
                className="field-textarea"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what this workflow automates..."
              />
            </div>

            <div className="kv-footer">
              <button type="button" className="btn btn--ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                <Save size={14} />
                {saving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
