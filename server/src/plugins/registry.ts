import fs from 'node:fs/promises';
import path from 'node:path';
import type { PluginDefinition, PluginNodeConfig } from '@automate/shared';
import type { MemoryStore } from '../memory.js';
import { CATALOG_PLUGINS } from './catalog.js';
import { runInIsolatedProcess } from '../sandbox.js';
import { isLocalOnlyAiMode } from '../vignaAi.js';

function parseAgentToolCall(reply: string): { name: string; input?: unknown } | null {
  const cleaned = reply.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      tool_call?: { name?: string; input?: unknown };
    };
    const call = parsed.tool_call;
    return call?.name?.trim() ? { name: call.name.trim(), input: call.input } : null;
  } catch {
    return null;
  }
}

const BUILTIN_PLUGINS: PluginDefinition[] = [
  {
    id: 'ai-agent',
    name: 'AI Agent',
    description: 'Plan and act with a connected Chat Model, optional Memory, and workflow nodes as callable Tools.',
    accent: '#10b981',
    category: 'AI',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'systemPrompt',
        label: 'System Prompt',
        type: 'textarea',
        defaultValue: 'You are a helpful AI automation agent.',
        placeholder: 'Define the agent role and instructions...',
      },
      {
        key: 'prompt',
        label: 'User Prompt (supports {{field}})',
        type: 'textarea',
        defaultValue: '{{message}}',
        placeholder: 'What should the agent do?',
        required: true,
      },
      {
        key: 'fallbackProvider',
        label: 'Model Provider (if no Chat Model node connected)',
        type: 'select',
        options: ['gemini', 'openai', 'anthropic'],
        defaultValue: 'gemini',
      },
      {
        key: 'fallbackApiKey',
        label: 'API Key (if no Chat Model node connected)',
        type: 'password',
        placeholder: 'Optional when Chat Model sub-node is connected',
      },
    ],
  },
  {
    id: 'simple-memory',
    name: 'Simple Memory',
    description: 'Stores recent chat history in memory for the AI Agent.',
    accent: '#22c55e',
    category: 'AI',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'sessionId',
        label: 'Session Key (supports {{field}})',
        type: 'text',
        defaultValue: 'default-session',
      },
      {
        key: 'windowLength',
        label: 'Context Window Length (messages)',
        type: 'number',
        defaultValue: 6,
      },
    ],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    description: 'Fetch latest channel videos, search YouTube, or read video stats.',
    accent: '#FF0000',
    category: 'Media',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'action',
        label: 'Action',
        type: 'select',
        defaultValue: 'latest_videos',
        options: ['latest_videos', 'search_videos', 'video_details'],
      },
      {
        key: 'target',
        label: 'Channel ID / Search Query / Video ID',
        type: 'text',
        placeholder: 'e.g. UC_x5XG1OV2P6uZZ5FSM9Ttw',
        required: true,
      },
      {
        key: 'apiKey',
        label: 'YouTube API Key (optional for Latest Videos)',
        type: 'password',
        placeholder: 'Paste YouTube Data API v3 key or leave blank for RSS',
      },
      {
        key: 'maxResults',
        label: 'Max Results',
        type: 'number',
        defaultValue: 5,
      },
    ],
  },
  {
    id: 'discord',
    name: 'Discord Webhook',
    description: 'Send messages to a Discord channel via webhook URL.',
    accent: '#5865F2',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook URL',
        type: 'text',
        placeholder: 'https://discord.com/api/webhooks/...',
        required: true,
      },
      {
        key: 'username',
        label: 'Bot Username',
        type: 'text',
        placeholder: 'Automate Bot',
        defaultValue: 'Automate Bot',
      },
      {
        key: 'content',
        label: 'Message Content (supports {{field}})',
        type: 'textarea',
        placeholder: 'New event received for {{user}}!',
        defaultValue: 'Workflow event: {{status}}',
        required: true,
      },
    ],
  },
  {
    id: 'slack',
    name: 'Slack Webhook',
    description: 'Post notifications to a Slack channel.',
    accent: '#E01E5A',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'webhookUrl',
        label: 'Incoming Webhook URL',
        type: 'text',
        placeholder: 'https://hooks.slack.com/services/...',
        required: true,
      },
      {
        key: 'text',
        label: 'Message Text (supports {{field}})',
        type: 'textarea',
        placeholder: 'Alert: {{message}}',
        defaultValue: 'Notification from Automate',
        required: true,
      },
    ],
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Create an issue or fetch repository details via GitHub API.',
    accent: '#24292F',
    category: 'Developer',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        options: ['get_repo', 'create_issue'],
        defaultValue: 'get_repo',
      },
      {
        key: 'repo',
        label: 'Repository (owner/name)',
        type: 'text',
        placeholder: 'octocat/Hello-World',
        required: true,
      },
      {
        key: 'token',
        label: 'Personal Access Token (optional for public get_repo)',
        type: 'password',
        placeholder: 'ghp_...',
      },
      {
        key: 'title',
        label: 'Issue Title (for create_issue)',
        type: 'text',
        placeholder: 'Automated issue: {{title}}',
      },
      {
        key: 'body',
        label: 'Issue Body (for create_issue)',
        type: 'textarea',
        placeholder: 'Details: {{details}}',
      },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Generate text, summaries, or JSON with Google Gemini models.',
    accent: '#4285F4',
    category: 'AI Models',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'model',
        label: 'Gemini Model',
        type: 'select',
        options: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
        defaultValue: 'gemini-2.5-flash',
      },
      {
        key: 'apiKey',
        label: 'Gemini API Key',
        type: 'password',
        placeholder: 'AIza...',
        required: true,
      },
      {
        key: 'systemPrompt',
        label: 'System Instructions (optional)',
        type: 'text',
        placeholder: 'You are a helpful automation assistant.',
      },
      {
        key: 'prompt',
        label: 'Prompt (supports {{field}})',
        type: 'textarea',
        placeholder: 'Summarize this: {{message}}',
        required: true,
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    description: 'Run prompts with Claude Sonnet or Haiku models.',
    accent: '#D97757',
    category: 'AI Models',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'model',
        label: 'Claude Model',
        type: 'select',
        options: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
        defaultValue: 'claude-sonnet-4-20250514',
      },
      {
        key: 'apiKey',
        label: 'Anthropic API Key',
        type: 'password',
        placeholder: 'sk-ant-...',
        required: true,
      },
      {
        key: 'systemPrompt',
        label: 'System Prompt (optional)',
        type: 'text',
        placeholder: 'Be concise and return structured insights.',
      },
      {
        key: 'prompt',
        label: 'Prompt (supports {{field}})',
        type: 'textarea',
        placeholder: 'Analyze this payload: {{body}}',
        required: true,
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI / ChatGPT',
    description: 'Run prompts with GPT-4o, o3-mini, or any OpenAI-compatible API.',
    accent: '#10A37F',
    category: 'AI Models',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'model',
        label: 'Model',
        type: 'select',
        options: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o3-mini'],
        defaultValue: 'gpt-4o-mini',
      },
      {
        key: 'apiKey',
        label: 'API Key',
        type: 'password',
        placeholder: 'sk-...',
        required: true,
      },
      {
        key: 'systemPrompt',
        label: 'System Prompt (optional)',
        type: 'text',
        placeholder: 'You are a helpful assistant.',
      },
      {
        key: 'prompt',
        label: 'Prompt (supports {{field}})',
        type: 'textarea',
        placeholder: 'Summarize this payload: {{body}}',
        required: true,
      },
      {
        key: 'baseUrl',
        label: 'API Base URL (change for OpenRouter / Groq)',
        type: 'text',
        defaultValue: 'https://api.openai.com/v1',
      },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama (Local AI)',
    description: 'Run local open-source AI models (Llama, Qwen, Gemma) with zero API key.',
    accent: '#F4F4F5',
    category: 'AI Models',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'baseUrl',
        label: 'Ollama URL',
        type: 'text',
        defaultValue: 'http://localhost:11434',
      },
      {
        key: 'model',
        label: 'Local Model Name',
        type: 'text',
        defaultValue: 'llama3.2',
        placeholder: 'llama3.2, qwen2.5, gemma3',
      },
      {
        key: 'prompt',
        label: 'Prompt (supports {{field}})',
        type: 'textarea',
        placeholder: 'Process this text: {{text}}',
        required: true,
      },
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram Bot',
    description: 'Send messages to a Telegram chat or channel via Bot API.',
    accent: '#26A5E4',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'botToken',
        label: 'Bot Token',
        type: 'password',
        placeholder: '123456:ABC-DEF...',
        required: true,
      },
      {
        key: 'chatId',
        label: 'Chat ID',
        type: 'text',
        placeholder: '@mychannel or 123456789',
        required: true,
      },
      {
        key: 'text',
        label: 'Message Text (supports {{field}})',
        type: 'textarea',
        defaultValue: '{{reply}}',
        required: true,
      },
    ],
  },
  {
    id: 'notion',
    name: 'Notion',
    description: 'Create a page or append content in a Notion database.',
    accent: '#E4E4E7',
    category: 'Productivity',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'token',
        label: 'Notion Integration Token',
        type: 'password',
        placeholder: 'secret_...',
        required: true,
      },
      {
        key: 'databaseId',
        label: 'Database ID',
        type: 'text',
        required: true,
      },
      {
        key: 'title',
        label: 'Page Title (supports {{field}})',
        type: 'text',
        defaultValue: '{{title}}',
        required: true,
      },
    ],
  },
  {
    id: 'set-fields',
    name: 'Edit Fields (Set)',
    description: 'Map, rename, or add fields to the workflow data without writing code.',
    accent: '#8b5cf6',
    category: 'Data transformation',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'fieldName',
        label: 'Field Name to Set',
        type: 'text',
        defaultValue: 'summary',
        required: true,
      },
      {
        key: 'fieldValue',
        label: 'Value (supports {{field}})',
        type: 'textarea',
        defaultValue: '{{reply}}',
        required: true,
      },
    ],
  },
  {
    id: 'resend',
    name: 'Email (Resend)',
    description: 'Send transactional emails via Resend API.',
    accent: '#f43f5e',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'apiKey',
        label: 'Resend API Key',
        type: 'password',
        placeholder: 're_...',
        required: true,
      },
      {
        key: 'from',
        label: 'From Email',
        type: 'text',
        defaultValue: 'Automate <onboarding@resend.dev>',
        required: true,
      },
      {
        key: 'to',
        label: 'To Email (supports {{field}})',
        type: 'text',
        placeholder: 'user@example.com',
        required: true,
      },
      {
        key: 'subject',
        label: 'Subject (supports {{field}})',
        type: 'text',
        defaultValue: 'Automation Notification',
        required: true,
      },
      {
        key: 'html',
        label: 'HTML / Text Body (supports {{field}})',
        type: 'textarea',
        defaultValue: '<p>{{reply}}</p>',
        required: true,
      },
    ],
  },
  {
    id: 'airtable',
    name: 'Airtable',
    description: 'Create a record in an Airtable base table.',
    accent: '#f59e0b',
    category: 'Productivity',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'token',
        label: 'Personal Access Token',
        type: 'password',
        placeholder: 'pat...',
        required: true,
      },
      {
        key: 'baseId',
        label: 'Base ID',
        type: 'text',
        placeholder: 'appXXXXXXXXXXXXXX',
        required: true,
      },
      {
        key: 'tableName',
        label: 'Table Name',
        type: 'text',
        defaultValue: 'Tasks',
        required: true,
      },
      {
        key: 'name',
        label: 'Name Field Value (supports {{field}})',
        type: 'text',
        defaultValue: '{{title}}',
        required: true,
      },
    ],
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    description: 'Read or append rows in a Google Spreadsheet.',
    accent: '#0F9D58',
    category: 'Productivity',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        options: ['read_rows', 'append_row'],
        defaultValue: 'read_rows',
      },
      {
        key: 'spreadsheetId',
        label: 'Spreadsheet ID',
        type: 'text',
        placeholder: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        required: true,
      },
      {
        key: 'range',
        label: 'Sheet & Range',
        type: 'text',
        defaultValue: 'Sheet1!A1:Z100',
      },
      {
        key: 'accessToken',
        label: 'OAuth Access Token',
        type: 'password',
        required: true,
      },
      {
        key: 'rowValuesJson',
        label: 'Row Values JSON Array (for append_row)',
        type: 'textarea',
        defaultValue: '["{{name}}", "{{email}}"]',
      },
    ],
  },
  {
    id: 'stripe',
    name: 'Stripe',
    description: 'List customers, charges, or create payment links.',
    accent: '#635BFF',
    category: 'Payments',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        options: ['list_customers', 'list_charges', 'create_customer'],
        defaultValue: 'list_customers',
      },
      {
        key: 'apiKey',
        label: 'Stripe Secret Key',
        type: 'password',
        placeholder: 'sk_live_... or sk_test_...',
        required: true,
      },
      {
        key: 'email',
        label: 'Customer Email (for create_customer)',
        type: 'text',
        placeholder: '{{email}}',
      },
      {
        key: 'name',
        label: 'Customer Name (for create_customer)',
        type: 'text',
        placeholder: '{{name}}',
      },
    ],
  },
  {
    id: 'supabase',
    name: 'Supabase',
    description: 'Select or insert rows in a Supabase Postgres table.',
    accent: '#3ECF8E',
    category: 'Databases',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        options: ['select', 'insert'],
        defaultValue: 'select',
      },
      {
        key: 'projectUrl',
        label: 'Supabase Project URL',
        type: 'text',
        placeholder: 'https://xyzcompany.supabase.co',
        required: true,
      },
      {
        key: 'apiKey',
        label: 'Anon / Service Role Key',
        type: 'password',
        required: true,
      },
      {
        key: 'tableName',
        label: 'Table Name',
        type: 'text',
        defaultValue: 'leads',
        required: true,
      },
      {
        key: 'rowJson',
        label: 'Row JSON (for insert)',
        type: 'textarea',
        defaultValue: '{\n  "name": "{{name}}"\n}',
      },
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Cloud',
    description: 'Send WhatsApp messages via Meta Cloud API.',
    accent: '#25D366',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'phoneNumberId',
        label: 'Phone Number ID',
        type: 'text',
        required: true,
      },
      {
        key: 'accessToken',
        label: 'Meta Access Token',
        type: 'password',
        required: true,
      },
      {
        key: 'to',
        label: 'Recipient Phone (with country code)',
        type: 'text',
        placeholder: '15551234567',
        required: true,
      },
      {
        key: 'text',
        label: 'Message Text (supports {{field}})',
        type: 'textarea',
        defaultValue: '{{reply}}',
        required: true,
      },
    ],
  },
  {
    id: 'twilio',
    name: 'Twilio SMS',
    description: 'Send SMS alerts and notifications via Twilio.',
    accent: '#F22F46',
    category: 'Messaging',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'accountSid',
        label: 'Account SID',
        type: 'text',
        placeholder: 'AC...',
        required: true,
      },
      {
        key: 'authToken',
        label: 'Auth Token',
        type: 'password',
        required: true,
      },
      {
        key: 'from',
        label: 'From Phone Number',
        type: 'text',
        placeholder: '+15550001111',
        required: true,
      },
      {
        key: 'to',
        label: 'To Phone Number',
        type: 'text',
        placeholder: '+15559998888',
        required: true,
      },
      {
        key: 'body',
        label: 'SMS Body (supports {{field}})',
        type: 'textarea',
        defaultValue: '{{reply}}',
        required: true,
      },
    ],
  },
  {
    id: 'shopify',
    name: 'Shopify',
    description: 'Fetch recent orders or products from your Shopify store.',
    accent: '#96BF48',
    category: 'E-Commerce',
    builtIn: true,
    enabled: true,
    fields: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        options: ['list_orders', 'list_products'],
        defaultValue: 'list_orders',
      },
      {
        key: 'storeDomain',
        label: 'Store Domain',
        type: 'text',
        placeholder: 'my-store.myshopify.com',
        required: true,
      },
      {
        key: 'accessToken',
        label: 'Admin API Access Token',
        type: 'password',
        placeholder: 'shpat_...',
        required: true,
      },
    ],
  },
];

const BUILTIN_ICON_DOMAINS: Record<string, string> = {
  'ai-agent': 'vigna.app',
  'simple-memory': 'vigna.app',
  discord: 'discord.com',
  slack: 'slack.com',
  github: 'github.com',
  gemini: 'gemini.google.com',
  anthropic: 'claude.ai',
  openai: 'openai.com',
  ollama: 'ollama.com',
  telegram: 'telegram.org',
  notion: 'notion.so',
  'set-fields': 'vigna.app',
  resend: 'resend.com',
  airtable: 'airtable.com',
  'google-sheets': 'sheets.google.com',
  stripe: 'stripe.com',
  supabase: 'supabase.com',
  whatsapp: 'whatsapp.com',
  twilio: 'twilio.com',
  shopify: 'shopify.com',
};

const ALL_BUILTIN_PLUGINS: PluginDefinition[] = (() => {
  const coreIds = new Set(BUILTIN_PLUGINS.map((p) => p.id));
  const withIcons = BUILTIN_PLUGINS.map((p) => ({
    ...p,
    iconUrl: `https://www.google.com/s2/favicons?domain=${BUILTIN_ICON_DOMAINS[p.id] || 'vigna.app'}&sz=64`,
  }));
  const catalogFiltered = CATALOG_PLUGINS.filter((p) => !coreIds.has(p.id));
  return [...withIcons, ...catalogFiltered];
})();

interface UserPluginOverrides {
  disabled?: string[];
  enabled?: string[];
}

interface StoredPluginState {
  disabledBuiltIns: string[];
  enabledBuiltIns?: string[];
  customPlugins: PluginDefinition[];
  /** Per-tenant overrides. Without a key the global setting applies. */
  userOverrides?: Record<string, UserPluginOverrides>;
}

export class PluginRegistry {
  private filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'plugins.json');
  }

  async init(): Promise<void> {
    try {
      await fs.access(this.filePath);
    } catch {
      const initial: StoredPluginState = {
        disabledBuiltIns: [],
        customPlugins: [],
      };
      await fs.writeFile(this.filePath, JSON.stringify(initial, null, 2), 'utf-8');
    }
  }

  private async readState(): Promise<StoredPluginState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      return JSON.parse(raw) as StoredPluginState;
    } catch {
      return { disabledBuiltIns: [], customPlugins: [] };
    }
  }

  private async writeState(state: StoredPluginState): Promise<void> {
    await fs.writeFile(this.filePath, JSON.stringify(state, null, 2), 'utf-8');
  }

  async listPlugins(userId?: string): Promise<PluginDefinition[]> {
    const state = await this.readState();
    const overrides = (userId && state.userOverrides?.[userId]) || {};
    const disabledSet = new Set([...state.disabledBuiltIns, ...(overrides.disabled ?? [])]);
    const enabledSet = new Set([...(state.enabledBuiltIns ?? []), ...(overrides.enabled ?? [])]);
    const builtIns = ALL_BUILTIN_PLUGINS.map((p) => ({
      ...p,
      enabled: p.enabled ? !disabledSet.has(p.id) : enabledSet.has(p.id),
    }));
    // Custom plugins belong to the tenant that created them; legacy rows have
    // no owner and stay visible to everyone as instance-wide plugins.
    const custom = state.customPlugins.filter(
      (plugin) => !plugin.ownerId || plugin.ownerId === userId
    );
    return [...builtIns, ...custom];
  }

  async getPlugin(id: string, userId?: string): Promise<PluginDefinition | undefined> {
    const all = await this.listPlugins(userId);
    return all.find((p) => p.id === id);
  }

  async togglePlugin(id: string, userId?: string): Promise<PluginDefinition | undefined> {
    const state = await this.readState();
    if (userId) {
      const current = (await this.listPlugins(userId)).find((p) => p.id === id);
      if (!current) return undefined;
      const overrides = (state.userOverrides ??= {})[userId] ?? {};
      const disabled = new Set(overrides.disabled ?? []);
      const enabled = new Set(overrides.enabled ?? []);
      const globallyEnabled = ALL_BUILTIN_PLUGINS.some((p) => p.id === id && p.enabled)
        ? !state.disabledBuiltIns.includes(id)
        : (state.enabledBuiltIns ?? []).includes(id);
      if (current.enabled) {
        disabled.add(id);
        enabled.delete(id);
      } else {
        disabled.delete(id);
        enabled.add(id);
      }
      // A toggle that matches the global default needs no override.
      if (!current.enabled === globallyEnabled) {
        disabled.delete(id);
        enabled.delete(id);
      }
      const next: UserPluginOverrides = {};
      if (disabled.size > 0) next.disabled = [...disabled];
      if (enabled.size > 0) next.enabled = [...enabled];
      if (next.disabled || next.enabled) state.userOverrides![userId] = next;
      else delete state.userOverrides![userId];
      await this.writeState(state);
      return { ...current, enabled: !current.enabled };
    }

    const builtIn = ALL_BUILTIN_PLUGINS.find((p) => p.id === id);
    if (builtIn) {
      if (builtIn.enabled) {
        const idx = state.disabledBuiltIns.indexOf(id);
        if (idx >= 0) {
          state.disabledBuiltIns.splice(idx, 1);
        } else {
          state.disabledBuiltIns.push(id);
        }
        await this.writeState(state);
        return { ...builtIn, enabled: idx >= 0 };
      } else {
        const enabledList = state.enabledBuiltIns ?? [];
        const idx = enabledList.indexOf(id);
        if (idx >= 0) {
          enabledList.splice(idx, 1);
        } else {
          enabledList.push(id);
        }
        state.enabledBuiltIns = enabledList;
        await this.writeState(state);
        return { ...builtIn, enabled: idx < 0 };
      }
    }

    const custom = state.customPlugins.find((p) => p.id === id);
    if (!custom) return undefined;
    if (custom.ownerId && custom.ownerId !== userId) return undefined;
    custom.enabled = !custom.enabled;
    await this.writeState(state);
    return custom;
  }

  async addCustomPlugin(
    input: Omit<PluginDefinition, 'builtIn' | 'enabled'> & { id?: string },
    ownerId?: string
  ): Promise<PluginDefinition> {
    const state = await this.readState();
    const slug =
      input.id?.trim() ||
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `custom-${Date.now().toString(36)}`;

    const existing = BUILTIN_PLUGINS.some((p) => p.id === slug) ||
      state.customPlugins.some((p) => p.id === slug);
    const id = existing ? `${slug}-${Date.now().toString(36)}` : slug;

    const plugin: PluginDefinition = {
      ...input,
      id,
      builtIn: false,
      enabled: true,
      ...(ownerId ? { ownerId } : {}),
    };
    state.customPlugins.push(plugin);
    await this.writeState(state);
    return plugin;
  }

  async deleteCustomPlugin(id: string, userId?: string): Promise<boolean> {
    const state = await this.readState();
    const target = state.customPlugins.find((p) => p.id === id);
    // Only the owning tenant may delete a custom plugin.
    if (!target || (target.ownerId && target.ownerId !== userId)) return false;
    const next = state.customPlugins.filter((p) => p.id !== id);
    if (next.length === state.customPlugins.length) return false;
    state.customPlugins = next;
    await this.writeState(state);
    return true;
  }

  async executePlugin(
    pluginId: string,
    config: PluginNodeConfig,
    input: unknown,
    interpolate: (tpl: string, data: unknown) => string,
    memoryStore?: MemoryStore,
    runToolNode?: (toolNode: unknown, toolInput: unknown) => Promise<unknown>,
    userId?: string
  ): Promise<unknown> {
    const plugin = await this.getPlugin(pluginId, userId);
    if (!plugin) {
      throw new Error(`Plugin "${pluginId}" is not installed`);
    }
    if (!plugin.enabled) {
      throw new Error(`Plugin "${plugin.name}" is disabled`);
    }

    // Interpolate string config fields
    const resolved: Record<string, string | number | boolean | undefined> = {};
    for (const [k, v] of Object.entries(config)) {
      resolved[k] = typeof v === 'string' ? interpolate(v, input) : v;
    }

    if (isLocalOnlyAiMode() && ['openai', 'anthropic', 'gemini'].includes(pluginId)) {
      throw new Error(
        `Cloud AI provider "${pluginId}" is blocked because VIGNA_AI_LOCAL_ONLY=true`
      );
    }

    switch (pluginId) {
      case 'discord': {
        const webhookUrl = String(resolved.webhookUrl || '');
        if (!webhookUrl) throw new Error('Discord Webhook URL is required');
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: resolved.username || 'Automate Bot',
            content: String(resolved.content || ''),
          }),
        });
        return { status: res.status, ok: res.ok, sent: resolved.content };
      }

      case 'slack': {
        const webhookUrl = String(resolved.webhookUrl || '');
        if (!webhookUrl) throw new Error('Slack Webhook URL is required');
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: String(resolved.text || '') }),
        });
        return { status: res.status, ok: res.ok, sent: resolved.text };
      }

      case 'github': {
        const repo = String(resolved.repo || '');
        if (!repo) throw new Error('GitHub repository (owner/name) is required');
        const headers: Record<string, string> = {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Automate-App',
        };
        if (resolved.token) {
          headers.Authorization = `Bearer ${String(resolved.token)}`;
        }
        if (resolved.operation === 'create_issue') {
          const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: String(resolved.title || 'Automated Issue'),
              body: String(resolved.body || ''),
            }),
          });
          return { status: res.status, ok: res.ok, data: await res.json() };
        }
        const res = await fetch(`https://api.github.com/repos/${repo}`, { headers });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }


      case 'gemini': {
        const apiKey = String(resolved.apiKey || '');
        if (!apiKey) throw new Error('Gemini API Key is required');
        const model = String(resolved.model || 'gemini-2.5-flash');
        const body: Record<string, unknown> = {
          contents: [{ parts: [{ text: String(resolved.prompt || '') }] }],
        };
        if (resolved.systemPrompt) {
          body.systemInstruction = { parts: [{ text: String(resolved.systemPrompt) }] };
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        );
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(data.error?.message || `Gemini API error (${res.status})`);
        }
        return {
          model,
          reply: data.candidates?.[0]?.content?.parts?.[0]?.text ?? null,
          raw: data,
        };
      }

      case 'anthropic': {
        const apiKey = String(resolved.apiKey || '');
        if (!apiKey) throw new Error('Anthropic API Key is required');
        const model = String(resolved.model || 'claude-sonnet-4-20250514');
        const body: Record<string, unknown> = {
          model,
          max_tokens: 1024,
          messages: [{ role: 'user', content: String(resolved.prompt || '') }],
        };
        if (resolved.systemPrompt) {
          body.system = String(resolved.systemPrompt);
        }
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as {
          content?: Array<{ text?: string }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(data.error?.message || `Anthropic API error (${res.status})`);
        }
        return {
          model,
          reply: data.content?.[0]?.text ?? null,
          raw: data,
        };
      }

      case 'openai': {
        const baseUrl = String(resolved.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
        const apiKey = String(resolved.apiKey || '');
        if (!apiKey) throw new Error('API Key is required');
        const model = String(resolved.model || 'gpt-4o-mini');
        const messages: Array<{ role: string; content: string }> = [];
        if (resolved.systemPrompt) {
          messages.push({ role: 'system', content: String(resolved.systemPrompt) });
        }
        messages.push({ role: 'user', content: String(resolved.prompt || '') });
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, messages }),
        });
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(data.error?.message || `OpenAI API error (${res.status})`);
        }
        return {
          model,
          reply: data.choices?.[0]?.message?.content ?? null,
          raw: data,
        };
      }

      case 'youtube': {
        const action = String(resolved.action || 'latest_videos');
        const target = String(resolved.target || '').trim();
        const apiKey = String(resolved.apiKey || '').trim();
        const maxResults = Math.max(1, Math.min(25, Number(resolved.maxResults || 5)));
        if (!target) {
          throw new Error('Channel ID, Search Query, or Video ID is required.');
        }

        if (action === 'latest_videos' && !apiKey) {
          const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(target)}`;
          const res = await fetch(feedUrl);
          if (!res.ok) {
            throw new Error(`YouTube RSS error (${res.status}) — check your Channel ID`);
          }
          const xml = await res.text();
          const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, maxResults);
          const videos = entries.map((m) => {
            const block = m[1];
            const title = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
            const videoId = block.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/)?.[1] ?? '';
            const published = block.match(/<published>([\s\S]*?)<\/published>/)?.[1] ?? '';
            return {
              videoId,
              title,
              url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : '',
              published,
            };
          });
          return {
            source: 'youtube-rss',
            count: videos.length,
            videos,
            body: videos.map((v) => `${v.title} (${v.url})`).join('\n'),
          };
        }

        if (!apiKey) {
          throw new Error('YouTube API Key is required for search_videos and video_details.');
        }

        let url = '';
        if (action === 'latest_videos') {
          url = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${encodeURIComponent(target)}&order=date&type=video&maxResults=${maxResults}&key=${encodeURIComponent(apiKey)}`;
        } else if (action === 'search_videos') {
          url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(target)}&type=video&maxResults=${maxResults}&key=${encodeURIComponent(apiKey)}`;
        } else {
          url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(target)}&key=${encodeURIComponent(apiKey)}`;
        }

        const res = await fetch(url);
        const data = (await res.json()) as {
          items?: Array<{ id?: { videoId?: string } | string; snippet?: { title?: string } }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(data.error?.message || `YouTube API error (${res.status})`);
        }
        const videos = (data.items ?? []).map((item) => {
          const vid = typeof item.id === 'string' ? item.id : item.id?.videoId || '';
          return {
            videoId: vid,
            title: item.snippet?.title ?? '',
            url: vid ? `https://www.youtube.com/watch?v=${vid}` : '',
          };
        });
        return {
          source: 'youtube-api',
          count: videos.length,
          videos,
          body: videos.map((v) => `${v.title} (${v.url})`).join('\n'),
          raw: data,
        };
      }

      case 'ollama': {
        const baseUrl = String(resolved.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
        const model = String(resolved.model || 'llama3.2');
        const res = await fetch(`${baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            prompt: String(resolved.prompt || ''),
            stream: false,
          }),
        });
        const data = (await res.json()) as { response?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Ollama error (${res.status})`);
        }
        return {
          model,
          reply: data.response ?? null,
          raw: data,
        };
      }

      case 'telegram': {
        const botToken = String(resolved.botToken || '');
        const chatId = String(resolved.chatId || '');
        if (!botToken || !chatId) throw new Error('Telegram Bot Token and Chat ID are required');
        const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: String(resolved.text || ''),
          }),
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }


      case 'notion': {
        const token = String(resolved.token || '');
        const databaseId = String(resolved.databaseId || '');
        if (!token || !databaseId) throw new Error('Notion Token and Database ID are required');
        const res = await fetch('https://api.notion.com/v1/pages', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Notion-Version': '2022-06-28',
          },
          body: JSON.stringify({
            parent: { database_id: databaseId },
            properties: {
              Name: {
                title: [{ text: { content: String(resolved.title || 'New Item') } }],
              },
            },
          }),
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }


      case 'set-fields': {
        const fieldName = String(resolved.fieldName || 'value').trim();
        const base =
          input && typeof input === 'object' && !Array.isArray(input)
            ? (input as Record<string, unknown>)
            : {};
        return {
          ...base,
          [fieldName]: resolved.fieldValue,
        };
      }

      case 'simple-memory': {
        return {
          sessionId: String(resolved.sessionId || 'default-session'),
          windowLength: Number(resolved.windowLength || 6),
        };
      }

      case 'ai-agent': {
        const inputObj =
          input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
        const attachedModel = inputObj.__agentModel as
          | { provider: string; config: PluginNodeConfig }
          | undefined;
        const attachedMemory = inputObj.__agentMemory as
          | { sessionId: string; windowLength: number }
          | undefined;
        const attachedTools = inputObj.__agentTools as
          | Array<{ label: string; kind: string; node?: unknown }>
          | undefined;

        const provider =
          attachedModel?.provider ||
          String(resolved.fallbackProvider || (isLocalOnlyAiMode() ? 'ollama' : 'gemini'));
        let systemPrompt = String(resolved.systemPrompt || '');

        if (attachedTools && attachedTools.length > 0) {
          const toolList = attachedTools.map((t) => `- ${t.label} (${t.kind})`).join('\n');
          systemPrompt += `\n\nYou can call only these connected workflow tools:\n${toolList}\nCall one tool at a time by replying with ONLY this JSON: {"tool_call": {"name": "<exact tool label>", "input": {}}}. The input is passed to the tool node. After a tool result is returned, decide whether to call another connected tool or answer the user. Never invent a tool name.`;
        }

        if (attachedMemory && memoryStore) {
          const history = await memoryStore.getHistory(
            attachedMemory.sessionId,
            attachedMemory.windowLength
          );
          if (history.length > 0) {
            const historyText = history
              .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
              .join('\n');
            systemPrompt += `\n\nRecent conversation history:\n${historyText}`;
          }
        }

        const userPrompt = String(resolved.prompt || '');
        const modelConfig: PluginNodeConfig = {
          ...(attachedModel?.config ?? {}),
          apiKey:
            (attachedModel?.config?.apiKey as string | undefined) ||
            String(resolved.fallbackApiKey || ''),
          systemPrompt,
          prompt: userPrompt,
        };

        let out = (await this.executePlugin(
          provider,
          modelConfig,
          input,
          interpolate,
          memoryStore,
          undefined,
          userId
        )) as { reply?: string | null } & Record<string, unknown>;

        const toolCalls: Array<{ name: string; input: unknown; result: unknown }> = [];
        const toolHistory: string[] = [];
        if (attachedTools?.length && runToolNode && out?.reply) {
          const maxToolCalls = 5;
          for (let callNumber = 0; callNumber < maxToolCalls; callNumber += 1) {
            const call = parseAgentToolCall(String(out.reply));
            if (!call) break;
            const matchedTool = attachedTools.find(
              (tool) => tool.label.toLowerCase() === call.name.toLowerCase()
            );
            if (!matchedTool?.node) {
              toolHistory.push(
                `Requested tool "${call.name}" is not connected. Available tools: ${attachedTools.map((tool) => tool.label).join(', ')}.`
              );
            } else {
              const toolInput = call.input ?? input;
              const toolResult = await runToolNode(matchedTool.node, toolInput);
              toolCalls.push({ name: matchedTool.label, input: toolInput, result: toolResult });
              const resultText = JSON.stringify(toolResult);
              toolHistory.push(
                `Tool "${matchedTool.label}" returned:\n${resultText.length > 6000 ? `${resultText.slice(0, 6000)}… (trimmed)` : resultText}`
              );
            }

            const isLastCall = callNumber === maxToolCalls - 1;
            out = (await this.executePlugin(
              provider,
              {
                ...modelConfig,
                prompt: [
                  userPrompt,
                  ...toolHistory,
                  isLastCall
                    ? 'You have reached the tool-call limit. Use the results above and give the user a final answer. Do not request another tool.'
                    : 'Use the results above. If another connected tool is needed, reply only with the required tool_call JSON. Otherwise give the user a final answer.',
                ].join('\n\n'),
              },
              input,
              interpolate,
              memoryStore,
              undefined,
              userId
            )) as { reply?: string | null } & Record<string, unknown>;
          }
        }

        if (toolCalls.length > 0) out.toolCalls = toolCalls;

        if (attachedMemory && memoryStore && out?.reply) {
          await memoryStore.appendTurn(attachedMemory.sessionId, userPrompt, String(out.reply));
        }
        return out;
      }

      case 'resend': {
        const apiKey = String(resolved.apiKey || '');
        if (!apiKey) throw new Error('Resend API Key is required');
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: String(resolved.from || 'onboarding@resend.dev'),
            to: [String(resolved.to || '')],
            subject: String(resolved.subject || 'Notification'),
            html: String(resolved.html || ''),
          }),
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }


      case 'airtable': {
        const token = String(resolved.token || '');
        const baseId = String(resolved.baseId || '');
        const tableName = String(resolved.tableName || 'Tasks');
        if (!token || !baseId) throw new Error('Airtable Token and Base ID are required');
        const res = await fetch(
          `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(tableName)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              records: [{ fields: { Name: String(resolved.name || 'New Record') } }],
            }),
          }
        );
        return { status: res.status, ok: res.ok, data: await res.json() };
      }


      case 'google-sheets': {
        const spreadsheetId = String(resolved.spreadsheetId || '');
        const token = String(resolved.accessToken || '');
        const range = String(resolved.range || 'Sheet1!A1:Z100');
        if (!spreadsheetId || !token) {
          throw new Error('Spreadsheet ID and OAuth Access Token are required');
        }
        const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
        if (resolved.operation === 'append_row') {
          const values = JSON.parse(String(resolved.rowValuesJson || '[]')) as unknown[];
          const res = await fetch(`${base}:append?valueInputOption=USER_ENTERED`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ values: [values] }),
          });
          return { status: res.status, ok: res.ok, data: await res.json() };
        }
        const res = await fetch(base, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      case 'stripe': {
        const apiKey = String(resolved.apiKey || '');
        if (!apiKey) throw new Error('Stripe Secret Key is required');
        const headers = { Authorization: `Bearer ${apiKey}` };
        if (resolved.operation === 'create_customer') {
          const params = new URLSearchParams();
          if (resolved.email) params.set('email', String(resolved.email));
          if (resolved.name) params.set('name', String(resolved.name));
          const res = await fetch('https://api.stripe.com/v1/customers', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString(),
          });
          return { status: res.status, ok: res.ok, data: await res.json() };
        }
        const endpoint =
          resolved.operation === 'list_charges' ? 'charges?limit=10' : 'customers?limit=10';
        const res = await fetch(`https://api.stripe.com/v1/${endpoint}`, { headers });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      case 'supabase': {
        const projectUrl = String(resolved.projectUrl || '').replace(/\/$/, '');
        const apiKey = String(resolved.apiKey || '');
        const table = String(resolved.tableName || '');
        if (!projectUrl || !apiKey || !table) {
          throw new Error('Supabase Project URL, API Key, and Table Name are required');
        }
        const headers: Record<string, string> = {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
        };
        if (resolved.operation === 'insert') {
          const res = await fetch(`${projectUrl}/rest/v1/${encodeURIComponent(table)}`, {
            method: 'POST',
            headers: {
              ...headers,
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: String(resolved.rowJson || '{}'),
          });
          return { status: res.status, ok: res.ok, data: await res.json() };
        }
        const res = await fetch(`${projectUrl}/rest/v1/${encodeURIComponent(table)}?select=*&limit=20`, {
          headers,
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      case 'whatsapp': {
        const phoneId = String(resolved.phoneNumberId || '');
        const token = String(resolved.accessToken || '');
        const to = String(resolved.to || '');
        if (!phoneId || !token || !to) {
          throw new Error('Phone Number ID, Access Token, and Recipient are required');
        }
        const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { body: String(resolved.text || '') },
          }),
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      case 'twilio': {
        const sid = String(resolved.accountSid || '');
        const token = String(resolved.authToken || '');
        const from = String(resolved.from || '');
        const to = String(resolved.to || '');
        if (!sid || !token || !from || !to) {
          throw new Error('Twilio SID, Auth Token, From, and To are required');
        }
        const params = new URLSearchParams({
          From: from,
          To: to,
          Body: String(resolved.body || ''),
        });
        const auth = Buffer.from(`${sid}:${token}`).toString('base64');
        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          }
        );
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      case 'shopify': {
        const domain = String(resolved.storeDomain || '').replace(/^https?:\/\//, '');
        const token = String(resolved.accessToken || '');
        if (!domain || !token) {
          throw new Error('Shopify Store Domain and Access Token are required');
        }
        const resource =
          resolved.operation === 'list_products' ? 'products.json?limit=20' : 'orders.json?limit=20&status=any';
        const res = await fetch(`https://${domain}/admin/api/2024-10/${resource}`, {
          headers: { 'X-Shopify-Access-Token': token },
        });
        return { status: res.status, ok: res.ok, data: await res.json() };
      }

      default: {
        // Generic HTTP execution for catalog plugins without custom handlerCode
        if (plugin.builtIn && !plugin.handlerCode && resolved.endpointUrl) {
          const url = String(resolved.endpointUrl);
          const method = String(resolved.method || 'POST');
          const headers: Record<string, string> = {};
          if (resolved.apiKey) {
            headers.Authorization = `Bearer ${String(resolved.apiKey)}`;
          }
          const init: RequestInit = { method, headers };
          if (!['GET', 'HEAD'].includes(method) && resolved.bodyJson) {
            headers['Content-Type'] = 'application/json';
            init.body = String(resolved.bodyJson);
          }
          const res = await fetch(url, init);
          const text = await res.text();
          let data: unknown = text;
          try {
            data = JSON.parse(text);
          } catch {
            // keep text
          }
          return { status: res.status, ok: res.ok, data };
        }

        // Custom plugin handler executed in isolated worker process
        const code = plugin.handlerCode || 'return { config, input };';
        return runInIsolatedProcess(
          code,
          { input: input ?? {}, config: resolved, isPlugin: true },
          5000
        );
      }
    }
  }
}
