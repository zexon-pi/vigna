import { useEffect, useState } from 'react';
import { Check, Copy, History, RotateCcw, Share2, Trash2, Users, X } from 'lucide-react';
import type {
  AuditLogEntry,
  TeamRole,
  User,
  Workflow,
  WorkflowVersion,
  Workspace,
  WorkspaceMember,
} from '@automate/shared';
import { api } from '../api';

interface ShareTeamModalProps {
  workflow: Workflow | null;
  currentUser: User | null;
  onWorkflowUpdated: (wf: Workflow) => void;
  onOpenAuth: () => void;
  onClose: () => void;
}

export function ShareTeamModal({
  workflow,
  currentUser,
  onWorkflowUpdated,
  onOpenAuth,
  onClose,
}: ShareTeamModalProps) {
  const [tab, setTab] = useState<'share' | 'team' | 'history'>('share');
  const [copied, setCopied] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedWsId, setSelectedWsId] = useState<string>('');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [newWsName, setNewWsName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('editor');
  const [versions, setVersions] = useState<WorkflowVersion[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [folderName, setFolderName] = useState(workflow?.folder || '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    try {
      const [wsList, logs, vers] = await Promise.all([
        currentUser ? api.listWorkspaces() : Promise.resolve([]),
        api.listAuditLogs(),
        workflow ? api.listWorkflowVersions(workflow.id) : Promise.resolve([]),
      ]);
      setWorkspaces(wsList);
      setAuditLogs(logs);
      setVersions(vers);
      setFolderName(workflow?.folder || '');
      if (wsList.length > 0 && !selectedWsId) {
        setSelectedWsId(wsList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void loadData();
  }, [currentUser?.id]);

  useEffect(() => {
    if (!selectedWsId || !currentUser) {
      setMembers([]);
      return;
    }
    api
      .listWorkspaceMembers(selectedWsId)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [selectedWsId, currentUser]);

  const shareUrl =
    workflow?.isPublic && workflow?.shareToken
      ? `${window.location.origin}/?share=${workflow.shareToken}`
      : '';

  const handleToggleShare = async () => {
    if (!workflow) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.shareWorkflow(workflow.id, !workflow.isPublic);
      onWorkflowUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const ws = await api.createWorkspace(newWsName.trim());
      setWorkspaces((prev) => [...prev, ws]);
      setSelectedWsId(ws.id);
      setNewWsName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWsId || !inviteEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const member = await api.addWorkspaceMember(selectedWsId, inviteEmail.trim(), inviteRole);
      setMembers((prev) => {
        const filtered = prev.filter((m) => m.userId !== member.userId);
        return [...filtered, member];
      });
      setInviteEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <Share2 size={17} />
            <span>Share &amp; Team</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          <div className="topbar__actions" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`btn ${tab === 'share' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setTab('share')}
            >
              <Share2 size={13} />
              <span>Share Workflow</span>
            </button>
            <button
              type="button"
              className={`btn ${tab === 'team' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setTab('team')}
            >
              <Users size={13} />
              <span>Team &amp; RBAC</span>
            </button>
            <button
              type="button"
              className={`btn ${tab === 'history' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setTab('history')}
            >
              <History size={13} />
              <span>Versions &amp; Audit</span>
            </button>
          </div>

          {error && <div className="validation-box validation-box--err">{error}</div>}

          {tab === 'share' && (
            <div className="field-group">
              {workflow ? (
                <>
                  <div className="panel-card">
                    <div className="panel-card__row">
                      <div>
                        <strong>{workflow.name}</strong>
                        <div className="node-subtitle">
                          {workflow.isPublic
                            ? 'Anyone with this link can view and clone a copy into their workspace.'
                            : 'Private workflow. Enable sharing to generate a read-only clone link.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${workflow.isPublic ? 'btn--danger' : 'btn--primary'}`}
                        disabled={busy}
                        onClick={handleToggleShare}
                      >
                        {workflow.isPublic ? 'Disable Link' : 'Create Share Link'}
                      </button>
                    </div>
                  </div>

                  {shareUrl && (
                    <div className="field-group" style={{ marginTop: 10 }}>
                      <label className="field-label">Public Share URL</label>
                      <div className="topbar__actions">
                        <input className="field-input" readOnly value={shareUrl} />
                        <button type="button" className="btn btn--primary" onClick={handleCopyLink}>
                          {copied ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copied ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="panel-empty">Select a workflow first to share it.</div>
              )}
            </div>
          )}

          {tab === 'team' && (
            <div className="field-group">
              {!currentUser ? (
                <div className="panel-card">
                  <div className="panel-card__row">
                    <span>Sign in to create team workspaces and invite collaborators.</span>
                    <button type="button" className="btn btn--primary" onClick={onOpenAuth}>
                      Sign In
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <form className="topbar__actions" onSubmit={handleCreateWorkspace}>
                    <input
                      className="field-input"
                      placeholder="New workspace name (e.g. Growth Ops)"
                      value={newWsName}
                      onChange={(e) => setNewWsName(e.target.value)}
                    />
                    <button type="submit" className="btn btn--primary" disabled={busy}>
                      Create Workspace
                    </button>
                  </form>

                  {workspaces.length > 0 && (
                    <div className="field-group" style={{ marginTop: 12 }}>
                      <label className="field-label">Active Team Workspace</label>
                      <select
                        className="field-input"
                        value={selectedWsId}
                        onChange={(e) => setSelectedWsId(e.target.value)}
                      >
                        {workspaces.map((ws) => (
                          <option key={ws.id} value={ws.id}>
                            {ws.name} ({ws.role})
                          </option>
                        ))}
                      </select>

                      <form
                        className="topbar__actions"
                        style={{ marginTop: 10 }}
                        onSubmit={handleInviteMember}
                      >
                        <input
                          className="field-input"
                          placeholder="Teammate email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                        />
                        <select
                          className="field-input"
                          style={{ width: 120 }}
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as TeamRole)}
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                          <option value="owner">Owner</option>
                        </select>
                        <button type="submit" className="btn btn--primary" disabled={busy}>
                          Invite
                        </button>
                      </form>

                      <div className="field-group" style={{ marginTop: 10 }}>
                        {members.map((m) => (
                          <div key={m.userId} className="panel-card">
                            <div className="panel-card__row">
                              <div>
                                <strong>{m.name}</strong> ({m.email})
                              </div>
                              <div className="topbar__actions">
                                <span className="badge badge--neutral">{m.role}</span>
                                {m.userId !== currentUser.id && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost"
                                    onClick={async () => {
                                      await api.removeWorkspaceMember(selectedWsId, m.userId);
                                      setMembers((prev) =>
                                        prev.filter((item) => item.userId !== m.userId)
                                      );
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="field-group">
              {workflow && (
                <div className="panel-card" style={{ marginBottom: 12 }}>
                  <label className="field-label">Workflow Folder</label>
                  <div className="topbar__actions">
                    <input
                      className="field-input"
                      placeholder="e.g. Marketing, Sales, Engineering"
                      value={folderName}
                      onChange={(e) => setFolderName(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const updated = await api.saveWorkflow({
                            ...workflow,
                            folder: folderName.trim() || undefined,
                          });
                          onWorkflowUpdated(updated);
                          const vers = await api.listWorkflowVersions(workflow.id);
                          setVersions(vers);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Save Folder
                    </button>
                  </div>
                </div>
              )}

              <label className="field-label">Version History ({versions.length})</label>
              <div className="field-group" style={{ marginBottom: 14 }}>
                {versions.length === 0 ? (
                  <div className="panel-empty">No saved versions yet. Save the workflow to create a snapshot.</div>
                ) : (
                  versions.slice(0, 8).map((v) => (
                    <div key={v.id} className="panel-card">
                      <div className="panel-card__row">
                        <div>
                          <strong>v{v.version}</strong> · {v.name}
                          <div className="cred-row__meta">
                            {new Date(v.createdAt).toLocaleString()} ({v.nodes.length} nodes)
                          </div>
                        </div>
                        {workflow && (
                          <button
                            type="button"
                            className="btn btn--ghost"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const restored = await api.restoreWorkflowVersion(workflow.id, v.id);
                                onWorkflowUpdated(restored);
                                setVersions(await api.listWorkflowVersions(workflow.id));
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            <RotateCcw size={12} /> Restore
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <label className="field-label">Audit Trail ({auditLogs.length})</label>
              <div className="field-group">
                {auditLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="panel-card">
                    <div className="panel-card__row">
                      <span>
                        <strong>{log.action}</strong> · {log.details || log.resourceId}
                      </span>
                      <span className="cred-row__meta">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
