import { useEffect, useState } from 'react';
import { Plus, Settings2, Trash2, X } from 'lucide-react';
import type { EnvVariable } from '@automate/shared';
import { api } from '../api';

interface EnvModalProps {
  onClose: () => void;
}

export function EnvModal({ onClose }: EnvModalProps) {
  const [vars, setVars] = useState<EnvVariable[]>([]);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');

  useEffect(() => {
    void api.listEnvVars().then(setVars);
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    const saved = await api.setEnvVar(key.trim(), value);
    setVars((prev) => {
      const filtered = prev.filter((v) => v.key !== saved.key);
      return [...filtered, saved].sort((a, b) => a.key.localeCompare(b.key));
    });
    setKey('');
    setValue('');
  };

  const handleDelete = async (k: string) => {
    await api.deleteEnvVar(k);
    setVars((prev) => prev.filter((v) => v.key !== k));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <Settings2 size={18} />
            <span>Environment Variables</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          <div className="inspector__hint">
            Define global variables here and use them in any node as{' '}
            <code>{'{{env.MY_VAR}}'}</code>.
          </div>

          <form className="cred-form" onSubmit={handleAdd}>
            <div className="kv-row" style={{ gridTemplateColumns: '1fr 1.5fr auto' }}>
              <input
                className="field-input code"
                placeholder="API_BASE_URL"
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase().replace(/\s+/g, '_'))}
              />
              <input
                className="field-input"
                placeholder="Value"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <button type="submit" className="btn btn--primary">
                <Plus size={14} /> Add
              </button>
            </div>
          </form>

          <div className="cred-list">
            {vars.length === 0 ? (
              <div className="panel-empty">No environment variables yet.</div>
            ) : (
              vars.map((v) => (
                <div key={v.key} className="cred-row">
                  <div>
                    <div className="cred-row__name code">
                      {'{{env.'}
                      {v.key}
                      {'}}'}
                    </div>
                    <div className="cred-row__meta">{v.value}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={() => void handleDelete(v.key)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
