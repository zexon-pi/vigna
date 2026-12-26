import type { Workflow } from '@automate/shared';

export type WorkflowTemplate = Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>;

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    name: 'AI Agent (Model, Memory & Tool)',
    description: 'A Vigna AI Agent wired to a Gemini chat model, conversation memory, and an HTTP tool.',
    active: false,
    nodes: [
      {
        id: 'c1',
        type: 'workflowNode',
        position: { x: 80, y: 140 },
        data: {
          label: 'When chat message received',
          kind: 'trigger:chat',
          config: {},
        },
      },
      {
        id: 'c2',
        type: 'workflowNode',
        position: { x: 380, y: 130 },
        data: {
          label: 'AI Agent',
          kind: 'plugin:ai-agent',
          config: {
            systemPrompt: 'You are a helpful automation agent. Use the connected HTTP tool when the user asks for the sample task data. Explain the result clearly.',
            prompt: '{{message}}',
            fallbackProvider: 'gemini',
            fallbackApiKey: '',
          },
        },
      },
      {
        id: 'c3',
        type: 'workflowNode',
        position: { x: 420, y: 390 },
        data: {
          label: 'Simple Memory',
          kind: 'plugin:simple-memory',
          config: { sessionId: 'default-session', windowLength: 6 },
        },
      },
      {
        id: 'c4',
        type: 'workflowNode',
        position: { x: 70, y: 360 },
        data: {
          label: 'Gemini Chat Model',
          kind: 'plugin:gemini',
          config: {
            model: 'gemini-2.5-flash',
            apiKey: '',
            systemPrompt: '',
            prompt: '{{message}}',
          },
        },
      },
      {
        id: 'c5',
        type: 'workflowNode',
        position: { x: 70, y: 540 },
        data: {
          label: 'HTTP Sample Tool',
          kind: 'action:http',
          config: {
            method: 'GET',
            url: 'https://jsonplaceholder.typicode.com/todos/1',
            headersJson: '{}',
            bodyJson: '',
          },
        },
      },
    ],
    edges: [
      { id: 'ec1-2', source: 'c1', target: 'c2' },
      { id: 'ec3-2', source: 'c3', target: 'c2', targetHandle: 'memory' },
      { id: 'ec4-2', source: 'c4', target: 'c2', targetHandle: 'model' },
      { id: 'ec5-2', source: 'c5', target: 'c2', targetHandle: 'tool' },
    ],
  },
  {
    name: 'Webhook → Gemini AI Summary → Discord',
    description: 'Summarize incoming webhook text with Google Gemini and post to Discord.',
    active: false,
    nodes: [
      {
        id: 'ai1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Webhook Trigger',
          kind: 'trigger:webhook',
          config: { slug: 'ai-inbox', method: 'POST' },
        },
      },
      {
        id: 'ai2',
        type: 'workflowNode',
        position: { x: 340, y: 160 },
        data: {
          label: 'Google Gemini',
          kind: 'plugin:gemini',
          config: {
            model: 'gemini-2.5-flash',
            apiKey: '',
            systemPrompt: 'Summarize the incoming message in 2 bullet points.',
            prompt: '{{body.message}}',
          },
        },
      },
      {
        id: 'ai3',
        type: 'workflowNode',
        position: { x: 630, y: 160 },
        data: {
          label: 'Discord Webhook',
          kind: 'plugin:discord',
          config: {
            webhookUrl: '',
            username: 'AI Summary Bot',
            content: '{{reply}}',
          },
        },
      },
    ],
    edges: [
      { id: 'eai1-2', source: 'ai1', target: 'ai2' },
      { id: 'eai2-3', source: 'ai2', target: 'ai3' },
    ],
  },
  {
    name: 'Scheduled API Check → Slack',
    description: 'Poll an API every 5 minutes and notify Slack if the check fails.',
    active: false,
    nodes: [
      {
        id: 's1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Every 5 Minutes',
          kind: 'trigger:cron',
          config: { expression: '*/5 * * * *' },
        },
      },
      {
        id: 's2',
        type: 'workflowNode',
        position: { x: 330, y: 160 },
        data: {
          label: 'Check Endpoint',
          kind: 'action:http',
          config: {
            method: 'GET',
            url: 'http://localhost:3001/api/health',
            headersJson: '{}',
            bodyJson: '',
          },
        },
      },
      {
        id: 's3',
        type: 'workflowNode',
        position: { x: 600, y: 160 },
        data: {
          label: 'Is Healthy?',
          kind: 'action:condition',
          config: { field: 'ok', operator: 'equals', value: 'true' },
        },
      },
      {
        id: 's4',
        type: 'workflowNode',
        position: { x: 890, y: 230 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            text: 'Health check failed with status {{status}}',
          },
        },
      },
    ],
    edges: [
      { id: 'es1-2', source: 's1', target: 's2' },
      { id: 'es2-3', source: 's2', target: 's3' },
      { id: 'es3-4', source: 's3', sourceHandle: 'false', target: 's4', label: 'false' },
    ],
  },
  {
    name: 'VIGNA AI: Webhook → Summarize → Email',
    description: 'Receive a webhook, summarize with VIGNA AI, and email the result.',
    active: false,
    nodes: [
      {
        id: 'v1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Webhook Trigger',
          kind: 'trigger:webhook',
          config: { slug: 'vigna-ai-inbox', method: 'POST' },
        },
      },
      {
        id: 'v2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'VIGNA AI Summarize',
          kind: 'action:vigna-ai',
          config: {
            operation: 'summarize',
            inputField: 'body.message',
            outputField: 'summary',
          },
        },
      },
      {
        id: 'v3',
        type: 'workflowNode',
        position: { x: 700, y: 160 },
        data: {
          label: 'Email (Resend)',
          kind: 'plugin:resend',
          config: {
            apiKey: '',
            from: 'Automate <onboarding@resend.dev>',
            to: '',
            subject: 'VIGNA AI Summary',
            html: '<p>{{summary}}</p>',
          },
        },
      },
    ],
    edges: [
      { id: 'ev1-2', source: 'v1', target: 'v2' },
      { id: 'ev2-3', source: 'v2', target: 'v3' },
    ],
  },
  {
    name: 'Stripe → Slack: New Payment Alert',
    description: 'Listen for new Stripe customers and post a notification to Slack.',
    active: false,
    nodes: [
      {
        id: 'p1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Stripe Customer',
          kind: 'plugin:stripe',
          config: {
            apiKey: '',
            operation: 'list_customers',
            email: '',
            maxPages: 1,
          },
        },
      },
      {
        id: 'p2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#sales',
            text: 'New Stripe customer: {{email}}',
          },
        },
      },
    ],
    edges: [{ id: 'ep1-2', source: 'p1', target: 'p2' }],
  },
  {
    name: 'Shopify → Slack: New Product Alert',
    description: 'Fetch recent Shopify products and alert Slack when a new one is added.',
    active: false,
    nodes: [
      {
        id: 'sh1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Shopify Products',
          kind: 'plugin:shopify',
          config: {
            shopDomain: '',
            apiKey: '',
            operation: 'list_products',
            title: '',
            bodyHtml: '',
            maxPages: 1,
          },
        },
      },
      {
        id: 'sh2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#ecommerce',
            text: 'New Shopify product: {{title}}',
          },
        },
      },
    ],
    edges: [{ id: 'esh1-2', source: 'sh1', target: 'sh2' }],
  },
  {
    name: 'Notion → Slack: New Page Alert',
    description: 'Query a Notion database and post new pages to Slack.',
    active: false,
    nodes: [
      {
        id: 'n1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Notion Query',
          kind: 'plugin:notion',
          config: {
            apiKey: '',
            operation: 'query_database',
            parentId: '',
            title: '',
            content: '{{message}}',
            databaseId: '',
            maxPages: 1,
          },
        },
      },
      {
        id: 'n2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#notion',
            text: 'New Notion page: {{title}}',
          },
        },
      },
    ],
    edges: [{ id: 'en1-2', source: 'n1', target: 'n2' }],
  },
  {
    name: 'Gmail → Slack: New Email Forward',
    description: 'List recent Gmail messages and forward summaries to Slack.',
    active: false,
    nodes: [
      {
        id: 'g1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Gmail Inbox',
          kind: 'plugin:gmail',
          config: {
            apiKey: '',
            operation: 'list_messages',
            to: '',
            subject: '',
            body: '{{message}}',
            query: 'in:inbox',
            maxPages: 1,
          },
        },
      },
      {
        id: 'g2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#support',
            text: 'New Gmail message: {{body}}',
          },
        },
      },
    ],
    edges: [{ id: 'eg1-2', source: 'g1', target: 'g2' }],
  },
  {
    name: 'Discord → Notion: Save Messages',
    description: 'Fetch recent Discord messages and save them to a Notion database.',
    active: false,
    nodes: [
      {
        id: 'd1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Discord Guilds',
          kind: 'plugin:discord',
          config: {
            apiKey: '',
            operation: 'list_guilds',
            channelId: '',
            content: '{{message}}',
            maxPages: 1,
          },
        },
      },
      {
        id: 'd2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Create Notion Page',
          kind: 'plugin:notion',
          config: {
            apiKey: '',
            operation: 'create_page',
            parentId: '',
            title: 'Discord Message',
            content: '{{content}}',
            databaseId: '',
            maxPages: 1,
          },
        },
      },
    ],
    edges: [{ id: 'ed1-2', source: 'd1', target: 'd2' }],
  },
  {
    name: 'Webhook → HTTP → Slack',
    description: 'Receive webhook data, log it via HTTP, and notify Slack.',
    active: false,
    nodes: [
      {
        id: 'w1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Webhook Trigger',
          kind: 'trigger:webhook',
          config: { slug: 'data-in', method: 'POST' },
        },
      },
      {
        id: 'w2',
        type: 'workflowNode',
        position: { x: 340, y: 160 },
        data: {
          label: 'Log via HTTP',
          kind: 'action:http',
          config: {
            method: 'POST',
            url: 'https://hooks.example.com/log',
            headersJson: '{}',
            bodyJson: '{{body}}',
          },
        },
      },
      {
        id: 'w3',
        type: 'workflowNode',
        position: { x: 620, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#webhooks',
            text: 'Webhook received: {{body}}',
          },
        },
      },
    ],
    edges: [
      { id: 'ew1-2', source: 'w1', target: 'w2' },
      { id: 'ew2-3', source: 'w2', target: 'w3' },
    ],
  },
  {
    name: 'Shopify → Email: New Order Confirmation',
    description: 'Fetch recent Shopify orders and send a confirmation email via Resend.',
    active: false,
    nodes: [
      {
        id: 'o1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Shopify Orders',
          kind: 'plugin:shopify',
          config: {
            shopDomain: '',
            apiKey: '',
            operation: 'list_orders',
            title: '',
            bodyHtml: '',
            maxPages: 1,
          },
        },
      },
      {
        id: 'o2',
        type: 'workflowNode',
        position: { x: 380, y: 160 },
        data: {
          label: 'Send Confirmation Email',
          kind: 'plugin:resend',
          config: {
            apiKey: '',
            from: 'Orders <orders@example.com>',
            to: '',
            subject: 'Your Shopify Order Confirmation',
            html: '<p>Thank you for your order: {{title}}</p>',
          },
        },
      },
    ],
    edges: [{ id: 'eo1-2', source: 'o1', target: 'o2' }],
  },
  {
    name: 'Scheduled → Stripe: Daily Customer Report',
    description: 'Run every day at 9 AM, list Stripe customers, and post count to Slack.',
    active: false,
    nodes: [
      {
        id: 'r1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Daily at 9 AM',
          kind: 'trigger:cron',
          config: { expression: '0 9 * * *' },
        },
      },
      {
        id: 'r2',
        type: 'workflowNode',
        position: { x: 330, y: 160 },
        data: {
          label: 'Stripe Customers',
          kind: 'plugin:stripe',
          config: {
            apiKey: '',
            operation: 'list_customers',
            email: '',
            maxPages: 1,
          },
        },
      },
      {
        id: 'r3',
        type: 'workflowNode',
        position: { x: 600, y: 160 },
        data: {
          label: 'Notify Slack',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#reports',
            text: 'Daily Stripe report: {{count}} customers',
          },
        },
      },
    ],
    edges: [
      { id: 'er1-2', source: 'r1', target: 'r2' },
      { id: 'er2-3', source: 'r2', target: 'r3' },
    ],
  },
  {
    name: 'Scheduled → Discord: Daily Standup Reminder',
    description: 'Run every weekday at 9 AM and post a standup reminder to Discord.',
    active: false,
    nodes: [
      {
        id: 'sd1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Weekday 9 AM',
          kind: 'trigger:cron',
          config: { expression: '0 9 * * 1-5' },
        },
      },
      {
        id: 'sd2',
        type: 'workflowNode',
        position: { x: 340, y: 160 },
        data: {
          label: 'Post Standup Reminder',
          kind: 'plugin:discord',
          config: {
            apiKey: '',
            operation: 'send_message',
            channelId: '',
            content: '@here Daily standup time! Please share your updates.',
            maxPages: 1,
          },
        },
      },
    ],
    edges: [{ id: 'esd1-2', source: 'sd1', target: 'sd2' }],
  },
  {
    name: 'Webhook → Airtable: Log Incoming Data',
    description: 'Receive webhook payloads and log them into an Airtable base.',
    active: false,
    nodes: [
      {
        id: 'wa1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Webhook Trigger',
          kind: 'trigger:webhook',
          config: { slug: 'airtable-log', method: 'POST' },
        },
      },
      {
        id: 'wa2',
        type: 'workflowNode',
        position: { x: 340, y: 160 },
        data: {
          label: 'Create Airtable Record',
          kind: 'plugin:airtable',
          config: {
            apiKey: '',
            baseId: '',
            tableName: '',
            operation: 'create_record',
            recordId: '',
            fieldsJson: '{{body}}',
            maxPages: 1,
          },
        },
      },
    ],
    edges: [{ id: 'ewa1-2', source: 'wa1', target: 'wa2' }],
  },
  {
    name: 'Webhook → Stripe: Create Customer',
    description: 'Receive webhook data and create a Stripe customer record.',
    active: false,
    nodes: [
      {
        id: 'wc1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Webhook Trigger',
          kind: 'trigger:webhook',
          config: { slug: 'create-customer', method: 'POST' },
        },
      },
      {
        id: 'wc2',
        type: 'workflowNode',
        position: { x: 340, y: 160 },
        data: {
          label: 'Create Stripe Customer',
          kind: 'plugin:stripe',
          config: {
            apiKey: '',
            operation: 'create_customer',
            email: '{{body.email}}',
            amount: 0,
            currency: 'usd',
            maxPages: 1,
          },
        },
      },
    ],
    edges: [{ id: 'ewc1-2', source: 'wc1', target: 'wc2' }],
  },
  {
    name: 'Slack → Discord: Channel Mirror',
    description: 'Post Slack messages to a Discord channel.',
    active: false,
    nodes: [
      {
        id: 'mir1',
        type: 'workflowNode',
        position: { x: 60, y: 160 },
        data: {
          label: 'Slack Messages',
          kind: 'plugin:slack',
          config: {
            webhookUrl: '',
            channel: '#general',
            text: '{{message}}',
          },
        },
      },
      {
        id: 'mir2',
        type: 'workflowNode',
        position: { x: 300, y: 160 },
        data: {
          label: 'Post to Discord',
          kind: 'plugin:discord',
          config: {
            apiKey: '',
            operation: 'send_message',
            channelId: '',
            content: 'From Slack: {{text}}',
            maxPages: 1,
          },
        },
      },
    ],
    edges: [{ id: 'emir1-2', source: 'mir1', target: 'mir2' }],
  },
];