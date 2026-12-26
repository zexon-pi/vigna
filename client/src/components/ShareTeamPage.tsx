import { useEffect, useState } from 'react';
import { Check, Copy, Plus, Trash2, UserPlus, X } from 'lucide-react';
import type { TeamRole, User, Workflow, Workspace, WorkspaceMember } from '@automate/shared';
import { api } from '../api';

interface ShareTeamPageProps {
  workflow: Workflow | null;
  currentUser: User | null;
  onWorkflowUpdated: (wf: Workflow) => void;
  onOpenAuth: () => void;
}

export function ShareTeamPage({
  workflow,
  currentUser,
  onWorkflowUpdated,
  onOpenAuth,
}: ShareTeamPageProps) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedWsId, setSelectedWsId] = useState('');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [inviting, setInviting] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('editor');
  const [newWsName, setNewWsName] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const loadWorkspaces = async () => {
    if (!currentUser) return;
    try {
      const list = await api.listWorkspaces();
      setWorkspaces(list);
      if (list[0] && !selectedWsId) setSelectedWsId(list[0].id);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    void loadWorkspaces();
  }, [currentUser]);

  useEffect(() => {
    if (!selectedWsId || !currentUser) return;
    void api
      .listWorkspaceMembers(selectedWsId)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [selectedWsId, currentUser]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setError('');
    try {
      const ws = await api.createWorkspace(newWsName.trim());
      setWorkspaces((prev) => [...prev, ws]);
      setSelectedWsId(ws.id);
      setNewWsName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWsId || !inviteEmail.trim()) return;
    setError('');
    try {
      const m = await api.addWorkspaceMember(selectedWsId, inviteEmail.trim(), inviteRole);
      setMembers((prev) => [...prev.filter((x) => x.userId !== m.userId), m]);
      setInviteEmail('');
      setInviting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedWsId) return;
    await api.removeWorkspaceMember(selectedWsId, userId);
    setMembers((prev) => prev.filter((m) => m.userId !== userId));
  };

  const handleToggleShare = async () => {
    if (!workflow) return;
    const updated = await api.shareWorkflow(workflow.id, !workflow.isPublic);
    onWorkflowUpdated(updated);
  };

  const shareUrl = workflow?.isPublic && workflow?.shareToken
    ? `${window.location.origin}/?share=${workflow.shareToken}`
    : '';

  const adminCount = members.filter((m) => m.role === 'owner').length;
  const memberCount = members.length - adminCount;

  if (!currentUser) {
    return (
      <div className="vigna-page">
        <div className="vigna-page__header">
          <div>
            <h1 className="vigna-page__title">Share &amp; Team</h1>
            <p className="vigna-page__subtitle">Manage team members and workspace permissions.</p>
          </div>
        </div>
        <div className="vigna-card" style={{ textAlign: 'center', padding: 36 }}>
          <p className="vigna-page__subtitle" style={{ marginBottom: 14 }}>
            Sign in to create team workspaces and invite collaborators.
          </p>
          <button type="button" className="btn btn--primary" onClick={onOpenAuth}>
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Share &amp; Team</h1>
          <p className="vigna-page__subtitle">Manage team members, roles, and workflow sharing.</p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {workspaces.length > 0 && (
            <select
              className="field-input"
              style={{ width: 180 }}
              value={selectedWsId}
              onChange={(e) => setSelectedWsId(e.target.value)}
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn btn--primary" onClick={() => setInviting((v) => !v)}>
            {inviting ? <X size={14} /> : <UserPlus size={14} />}
            <span>{inviting ? 'Cancel' : 'Invite Member'}</span>
          </button>
        </div>
      </div>

      {error && <div className="vigna-error-banner">{error}</div>}

      {/* 3 KPI Summary Cards */}
      <div className="vigna-metrics-3" style={{ margin: 0 }}>
        <div className="vigna-card">
          <div className="vigna-card__kpi">{members.length}</div>
          <div className="vigna-page__subtitle">Total Members</div>
        </div>
        <div className="vigna-card">
          <div className="vigna-card__kpi">{adminCount}</div>
          <div className="vigna-page__subtitle">Owners / Admins</div>
        </div>
        <div className="vigna-card">
          <div className="vigna-card__kpi">{memberCount}</div>
          <div className="vigna-page__subtitle">Editors &amp; Viewers</div>
        </div>
      </div>

      {inviting && selectedWsId && (
        <form className="vigna-card vigna-inline-form" onSubmit={(e) => void handleInvite(e)}>
          <input
            type="email"
            className="field-input"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            required
          />
          <select
            className="field-input"
            style={{ width: 140 }}
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as TeamRole)}
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
            <option value="owner">Owner</option>
          </select>
          <button type="submit" className="btn btn--primary">
            Send Invite
          </button>
        </form>
      )}

      {workspaces.length === 0 && (
        <form className="vigna-card vigna-inline-form" onSubmit={(e) => void handleCreateWorkspace(e)}>
          <input
            className="field-input"
            value={newWsName}
            onChange={(e) => setNewWsName(e.target.value)}
            placeholder="Create your first team workspace..."
            required
          />
          <button type="submit" className="btn btn--primary">
            <Plus size={14} /> Create Workspace
          </button>
        </form>
      )}

      <div className="vigna-card vigna-table-wrap">
        <table className="vigna-table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Status</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.userId}>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="pulse-badge" style={{ background: '#10b981' }}>
                      {(m.name || m.email || 'U')[0].toUpperCase()}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600 }}>{m.name || m.email}</div>
                      <div style={{ fontSize: 11, color: '#7d8680' }}>{m.email}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <span className="vigna-badge-pill">{m.role}</span>
                </td>
                <td>
                  <span className="vigna-badge-pill is-active">Active</span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  {m.userId !== currentUser.id && (
                    <button
                      type="button"
                      className="vigna-icon-delete"
                      onClick={() => void handleRemoveMember(m.userId)}
                      title="Remove member"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td colSpan={4} className="vigna-table-empty">
                  No workspace members yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {workflow && (
        <div className="vigna-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <strong style={{ fontSize: 13 }}>Public Share Link ({workflow.name})</strong>
            <div className="vigna-page__subtitle">
              {workflow.isPublic && shareUrl ? shareUrl : 'Enable public read-only link for this workflow.'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {workflow.isPublic && shareUrl && (
              <button
                type="button"
                className="vigna-btn-outline"
                onClick={() => {
                  void navigator.clipboard.writeText(shareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy Link'}
              </button>
            )}
            <button type="button" className="btn btn--primary" onClick={() => void handleToggleShare()}>
              {workflow.isPublic ? 'Disable Link' : 'Enable Public Link'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
