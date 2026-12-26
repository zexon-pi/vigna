export type AiProviderId =
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'ollama'
  | 'anthropic'
  | 'openai'
  | 'nvidia'
  | 'mistral'
  | 'deepseek'
  | 'xai-grok'
  | 'together'
  | 'perplexity'
  | 'cohere'
  | 'fireworks'
  | 'cerebras'
  | 'sambanova'
  | 'huggingface'
  | 'replicate'
  | 'azure-openai'
  | 'bedrock'
  | 'vertex-ai'
  | 'alibaba-qwen'
  | 'moonshot'
  | 'zhipu-glm'
  | 'minimax'
  | 'yi-01ai'
  | 'baichuan'
  | 'ai21'
  | 'novita'
  | 'deepinfra'
  | 'hyperbolic'
  | 'featherless'
  | 'lepton'
  | 'upstage';

export interface AiProviderDirectoryItem {
  id: AiProviderId;
  name: string;
  description: string;
  domain: string;
  keyUrl: string;
  keyLabel: string;
  supportsLiveCatalog?: boolean;
  requiresKey?: boolean;
}

export interface AiModelShowcaseItem {
  id: string;
  name: string;
  provider: AiProviderId;
  description: string;
  contextLength: number;
}

export const AI_MODEL_PROVIDERS: AiProviderDirectoryItem[] = [
  { id: 'gemini', name: 'Google Gemini', description: 'Gemini models for multimodal understanding, reasoning, and coding.', domain: 'ai.google.dev', keyUrl: 'https://aistudio.google.com/apikey', keyLabel: 'Google AI API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'openrouter', name: 'OpenRouter', description: 'Unified gateway to 100+ LLMs across providers.', domain: 'openrouter.ai', keyUrl: 'https://openrouter.ai/keys', keyLabel: 'OpenRouter API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'groq', name: 'Groq', description: 'Ultra-fast LPU inference for Llama and Mixtral models.', domain: 'groq.com', keyUrl: 'https://console.groq.com/keys', keyLabel: 'Groq API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'ollama', name: 'Ollama (Local)', description: 'Run open-weight models locally with zero cloud dependency.', domain: 'ollama.com', keyUrl: 'https://ollama.com/library', keyLabel: 'Local Ollama Base URL', supportsLiveCatalog: true, requiresKey: false },
  { id: 'anthropic', name: 'Anthropic', description: 'Claude models for writing, analysis, coding, and long-context tasks.', domain: 'anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', keyLabel: 'Anthropic API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'openai', name: 'OpenAI', description: 'GPT and o-series models for chat, reasoning, and tool calling.', domain: 'openai.com', keyUrl: 'https://platform.openai.com/api-keys', keyLabel: 'OpenAI API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'nvidia', name: 'NVIDIA NIM', description: 'NVIDIA-hosted chat models including Nemotron and partner models.', domain: 'nvidia.com', keyUrl: 'https://build.nvidia.com/', keyLabel: 'NVIDIA API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'mistral', name: 'Mistral AI', description: 'Frontier European open-weight and commercial models.', domain: 'mistral.ai', keyUrl: 'https://console.mistral.ai/api-keys/', keyLabel: 'Mistral API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'deepseek', name: 'DeepSeek', description: 'High-efficiency reasoning and coding models (V3 & R1).', domain: 'deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys', keyLabel: 'DeepSeek API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'xai-grok', name: 'xAI Grok', description: 'Grok models for real-time reasoning and chat.', domain: 'x.ai', keyUrl: 'https://console.x.ai/', keyLabel: 'xAI API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'together', name: 'Together AI', description: 'Serverless inference for open-source Llama and Qwen models.', domain: 'together.ai', keyUrl: 'https://api.together.xyz/settings/api-keys', keyLabel: 'Together API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'perplexity', name: 'Perplexity AI', description: 'Online Sonar models with real-time web search and citations.', domain: 'perplexity.ai', keyUrl: 'https://www.perplexity.ai/settings/api', keyLabel: 'Perplexity API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'cohere', name: 'Cohere', description: 'Enterprise Command models, embeddings, and reranking.', domain: 'cohere.com', keyUrl: 'https://dashboard.cohere.com/api-keys', keyLabel: 'Cohere API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'fireworks', name: 'Fireworks AI', description: 'Ultra-fast serverless and fine-tuned open model inference.', domain: 'fireworks.ai', keyUrl: 'https://fireworks.ai/account/api-keys', keyLabel: 'Fireworks API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'cerebras', name: 'Cerebras', description: 'Wafer-scale ultra-low-latency LLM inference.', domain: 'cerebras.ai', keyUrl: 'https://cloud.cerebras.ai/', keyLabel: 'Cerebras API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'sambanova', name: 'SambaNova', description: 'High-speed enterprise Llama and DeepSeek inference.', domain: 'sambanova.ai', keyUrl: 'https://cloud.sambanova.ai/apis', keyLabel: 'SambaNova API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'huggingface', name: 'Hugging Face', description: 'Inference Providers router for open-source models.', domain: 'huggingface.co', keyUrl: 'https://huggingface.co/settings/tokens', keyLabel: 'Hugging Face Token', supportsLiveCatalog: true, requiresKey: true },
  { id: 'replicate', name: 'Replicate', description: 'Run open-source language, image, and audio models.', domain: 'replicate.com', keyUrl: 'https://replicate.com/account/api-tokens', keyLabel: 'Replicate API token', supportsLiveCatalog: false, requiresKey: true },
  { id: 'azure-openai', name: 'Azure OpenAI', description: 'Enterprise OpenAI models hosted on Microsoft Azure.', domain: 'azure.microsoft.com', keyUrl: 'https://portal.azure.com/', keyLabel: 'Azure OpenAI API key', supportsLiveCatalog: false, requiresKey: true },
  { id: 'bedrock', name: 'AWS Bedrock', description: 'Managed Claude, Nova, and Llama models on AWS.', domain: 'aws.amazon.com', keyUrl: 'https://console.aws.amazon.com/bedrock/', keyLabel: 'AWS Bedrock Credentials', supportsLiveCatalog: false, requiresKey: true },
  { id: 'vertex-ai', name: 'Google Vertex AI', description: 'Enterprise Gemini and partner models on Google Cloud.', domain: 'cloud.google.com', keyUrl: 'https://console.cloud.google.com/vertex-ai', keyLabel: 'Vertex AI Token / SA', supportsLiveCatalog: false, requiresKey: true },
  { id: 'alibaba-qwen', name: 'Alibaba Qwen (DashScope)', description: 'Official Qwen Max, Plus, Coder, and QwQ reasoning models.', domain: 'alibabacloud.com', keyUrl: 'https://modelstudio.console.alibabacloud.com/', keyLabel: 'DashScope API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'moonshot', name: 'Moonshot AI (Kimi)', description: 'Long-context Kimi and Moonshot foundation models.', domain: 'moonshot.ai', keyUrl: 'https://platform.moonshot.ai/console/api-keys', keyLabel: 'Moonshot API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'zhipu-glm', name: 'Zhipu AI (GLM)', description: 'GLM-4 flagship multilingual and tool-calling models.', domain: 'bigmodel.cn', keyUrl: 'https://open.bigmodel.cn/', keyLabel: 'Zhipu API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'minimax', name: 'MiniMax', description: 'Ultra-long-context MiniMax-Text-01 and speech/chat models.', domain: 'minimax.io', keyUrl: 'https://platform.minimax.io/', keyLabel: 'MiniMax API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'yi-01ai', name: '01.AI (Yi)', description: 'Yi-Lightning and Yi-Large models by 01.AI.', domain: '01.ai', keyUrl: 'https://platform.01.ai/', keyLabel: '01.AI API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'baichuan', name: 'Baichuan AI', description: 'Baichuan4 enterprise bilingual foundation models.', domain: 'baichuan-ai.com', keyUrl: 'https://platform.baichuan-ai.com/', keyLabel: 'Baichuan API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'ai21', name: 'AI21 Labs', description: 'Jamba 1.5 hybrid SSM-Transformer long-context models.', domain: 'ai21.com', keyUrl: 'https://studio.ai21.com/account/api-key', keyLabel: 'AI21 API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'novita', name: 'Novita AI', description: 'Serverless Llama, DeepSeek, and Qwen inference.', domain: 'novita.ai', keyUrl: 'https://novita.ai/settings/key-management', keyLabel: 'Novita API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'deepinfra', name: 'DeepInfra', description: 'Fast, low-cost serverless open-weight model API.', domain: 'deepinfra.com', keyUrl: 'https://deepinfra.com/dash/api_keys', keyLabel: 'DeepInfra API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'hyperbolic', name: 'Hyperbolic', description: 'Decentralized & high-throughput open-weight AI inference.', domain: 'hyperbolic.xyz', keyUrl: 'https://app.hyperbolic.xyz/settings', keyLabel: 'Hyperbolic API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'featherless', name: 'Featherless AI', description: 'Serverless access to thousands of Hugging Face models.', domain: 'featherless.ai', keyUrl: 'https://featherless.ai/account/api-keys', keyLabel: 'Featherless API key', supportsLiveCatalog: true, requiresKey: true },
  { id: 'lepton', name: 'Lepton AI', description: 'High-speed serverless open-source model endpoints.', domain: 'lepton.ai', keyUrl: 'https://dashboard.lepton.ai/', keyLabel: 'Lepton API token', supportsLiveCatalog: true, requiresKey: true },
  { id: 'upstage', name: 'Upstage Solar', description: 'Solar Pro and Solar Mini enterprise language models.', domain: 'upstage.ai', keyUrl: 'https://console.upstage.ai/api-keys', keyLabel: 'Upstage API key', supportsLiveCatalog: true, requiresKey: true },
];

export const AI_SHOWCASE_MODELS: AiModelShowcaseItem[] = [
  // Google Gemini
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', provider: 'gemini', description: 'Most capable Gemini model for complex reasoning and coding.', contextLength: 1048576 },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', provider: 'gemini', description: 'Fast, cost-efficient multimodal model for high-throughput workflows.', contextLength: 1048576 },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', provider: 'gemini', description: 'Ultra-low-latency model for classification and routing.', contextLength: 1048576 },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', provider: 'gemini', description: 'Balanced multimodal generation and tool use.', contextLength: 1048576 },
  // OpenRouter
  { id: 'openrouter/auto', name: 'OpenRouter Auto', provider: 'openrouter', description: 'Automatically routes to the best model for the prompt.', contextLength: 200000 },
  { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet (OpenRouter)', provider: 'openrouter', description: 'High-accuracy coding and analysis via OpenRouter.', contextLength: 200000 },
  { id: 'openai/gpt-4o', name: 'GPT-4o (OpenRouter)', provider: 'openrouter', description: 'Multimodal OpenAI flagship via OpenRouter.', contextLength: 128000 },
  { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1 (OpenRouter)', provider: 'openrouter', description: 'Open-weight reasoning model via OpenRouter.', contextLength: 65536 },
  { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B (OpenRouter)', provider: 'openrouter', description: 'Fast open-weight instruction model.', contextLength: 131072 },
  // Groq
  { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', provider: 'groq', description: 'Low-latency 70B inference powered by Groq LPUs.', contextLength: 131072 },
  { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', provider: 'groq', description: 'Sub-second responses for lightweight tasks.', contextLength: 131072 },
  { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B', provider: 'groq', description: 'Fast MoE model for summarization and classification.', contextLength: 32768 },
  { id: 'gemma2-9b-it', name: 'Gemma 2 9B', provider: 'groq', description: 'Compact Google open model on Groq.', contextLength: 8192 },
  // Ollama (Local)
  { id: 'qwen2.5:1.5b', name: 'Qwen 2.5 1.5B', provider: 'ollama', description: 'Default offline VIGNA fallback model.', contextLength: 32768 },
  { id: 'qwen2.5:7b', name: 'Qwen 2.5 7B', provider: 'ollama', description: 'Higher-accuracy local Qwen model.', contextLength: 32768 },
  { id: 'llama3.2', name: 'Llama 3.2 3B', provider: 'ollama', description: 'Lightweight local general-purpose model.', contextLength: 131072 },
  { id: 'mistral', name: 'Mistral 7B', provider: 'ollama', description: 'Balanced local instruction model.', contextLength: 32768 },
  { id: 'deepseek-r1:7b', name: 'DeepSeek R1 7B', provider: 'ollama', description: 'Local step-by-step reasoning model.', contextLength: 65536 },
  // Anthropic
  { id: 'claude-opus-4-20250514', name: 'Claude Opus 4', provider: 'anthropic', description: 'Highest-capability Claude model for deep reasoning.', contextLength: 200000 },
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', provider: 'anthropic', description: 'Balanced intelligence and speed for agentic workflows.', contextLength: 200000 },
  { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', provider: 'anthropic', description: 'Hybrid reasoning and coding model.', contextLength: 200000 },
  { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', provider: 'anthropic', description: 'Fast, compact Claude model for classification and extraction.', contextLength: 200000 },
  // OpenAI
  { id: 'gpt-4.1', name: 'GPT-4.1', provider: 'openai', description: 'Flagship coding and instruction-following OpenAI model.', contextLength: 1047576 },
  { id: 'gpt-4o', name: 'GPT-4o', provider: 'openai', description: 'Flagship multimodal OpenAI model.', contextLength: 128000 },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openai', description: 'Fast, affordable model for everyday tasks.', contextLength: 128000 },
  { id: 'o3-mini', name: 'o3-mini', provider: 'openai', description: 'Fast stem and coding reasoning model.', contextLength: 200000 },
  { id: 'o1', name: 'o1', provider: 'openai', description: 'Deep reasoning model for hard multi-step problems.', contextLength: 200000 },
  // NVIDIA NIM
  { id: 'nvidia/nemotron-3.5-bolt-e4b', name: 'Nemotron 3.5 Bolt e4b', provider: 'nvidia', description: 'Default VIGNA cloud model on NVIDIA NIM.', contextLength: 131072 },
  { id: 'nvidia/llama-3.1-nemotron-70b-instruct', name: 'Llama 3.1 Nemotron 70B', provider: 'nvidia', description: 'High-accuracy NVIDIA-tuned instruction model.', contextLength: 131072 },
  { id: 'qwen/qwen2.5-72b-instruct', name: 'Qwen 2.5 72B (NIM)', provider: 'nvidia', description: 'Large multilingual open model on NIM.', contextLength: 32768 },
  // Mistral AI
  { id: 'mistral-large-latest', name: 'Mistral Large', provider: 'mistral', description: 'Flagship multilingual reasoning model.', contextLength: 128000 },
  { id: 'codestral-latest', name: 'Codestral', provider: 'mistral', description: 'Specialized code generation model.', contextLength: 256000 },
  { id: 'mistral-small-latest', name: 'Mistral Small', provider: 'mistral', description: 'Low-latency enterprise model.', contextLength: 32768 },
  // DeepSeek
  { id: 'deepseek-chat', name: 'DeepSeek V3', provider: 'deepseek', description: 'High-efficiency general chat and coding model.', contextLength: 65536 },
  { id: 'deepseek-reasoner', name: 'DeepSeek R1', provider: 'deepseek', description: 'Step-by-step reasoning model.', contextLength: 65536 },
  // xAI Grok
  { id: 'grok-3', name: 'Grok 3', provider: 'xai-grok', description: 'Flagship xAI reasoning and chat model.', contextLength: 131072 },
  { id: 'grok-3-mini', name: 'Grok 3 Mini', provider: 'xai-grok', description: 'Fast reasoning model from xAI.', contextLength: 131072 },
  { id: 'grok-2-latest', name: 'Grok 2', provider: 'xai-grok', description: 'General-purpose xAI chat model.', contextLength: 131072 },
  // Together AI
  { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', name: 'Llama 3.3 70B Turbo', provider: 'together', description: 'Fast serverless Llama 3.3 70B on Together AI.', contextLength: 131072 },
  { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', name: 'Qwen 2.5 72B Turbo', provider: 'together', description: 'High-accuracy Qwen 2.5 on Together AI.', contextLength: 32768 },
  { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1 (Together)', provider: 'together', description: 'Serverless DeepSeek R1 reasoning.', contextLength: 65536 },
  // Perplexity AI
  { id: 'sonar-pro', name: 'Sonar Pro', provider: 'perplexity', description: 'Advanced search-grounded model with deep citations.', contextLength: 200000 },
  { id: 'sonar', name: 'Sonar', provider: 'perplexity', description: 'Fast web-grounded search and answer model.', contextLength: 127072 },
  { id: 'sonar-reasoning-pro', name: 'Sonar Reasoning Pro', provider: 'perplexity', description: 'Multi-step reasoning with live web citations.', contextLength: 127072 },
  // Cohere
  { id: 'command-a-03-2025', name: 'Command A', provider: 'cohere', description: 'Flagship enterprise Cohere model for RAG and tool use.', contextLength: 256000 },
  { id: 'command-r-plus', name: 'Command R+', provider: 'cohere', description: 'High-accuracy multilingual RAG model.', contextLength: 128000 },
  { id: 'command-r', name: 'Command R', provider: 'cohere', description: 'Balanced RAG and tool-use model.', contextLength: 128000 },
  // Fireworks AI
  { id: 'accounts/fireworks/models/llama-v3p3-70b-instruct', name: 'Llama 3.3 70B (Fireworks)', provider: 'fireworks', description: 'Fast serverless Llama 3.3 70B.', contextLength: 131072 },
  { id: 'accounts/fireworks/models/deepseek-r1', name: 'DeepSeek R1 (Fireworks)', provider: 'fireworks', description: 'High-speed DeepSeek R1 inference.', contextLength: 163840 },
  // Cerebras
  { id: 'llama-3.3-70b', name: 'Llama 3.3 70B (Cerebras)', provider: 'cerebras', description: 'Wafer-scale ultra-fast Llama 3.3 70B.', contextLength: 128000 },
  { id: 'llama3.1-8b', name: 'Llama 3.1 8B (Cerebras)', provider: 'cerebras', description: 'Sub-second 8B inference.', contextLength: 128000 },
  // SambaNova
  { id: 'Meta-Llama-3.3-70B-Instruct', name: 'Llama 3.3 70B (SambaNova)', provider: 'sambanova', description: 'Fast enterprise Llama 3.3 70B.', contextLength: 131072 },
  { id: 'DeepSeek-R1-Distill-Llama-70B', name: 'DeepSeek R1 Distill 70B', provider: 'sambanova', description: 'Fast distilled reasoning model.', contextLength: 131072 },
  // Hugging Face
  { id: 'Qwen/Qwen2.5-72B-Instruct', name: 'Qwen 2.5 72B Instruct', provider: 'huggingface', description: 'Open-weight flagship via HF Inference.', contextLength: 32768 },
  { id: 'meta-llama/Llama-3.3-70B-Instruct', name: 'Llama 3.3 70B Instruct', provider: 'huggingface', description: 'Open-weight Llama 3.3 via HF Inference.', contextLength: 131072 },
  // Replicate
  { id: 'meta/meta-llama-3-70b-instruct', name: 'Llama 3 70B (Replicate)', provider: 'replicate', description: 'Serverless Llama 3 70B on Replicate.', contextLength: 8192 },
  // Azure OpenAI
  { id: 'gpt-4o', name: 'Azure GPT-4o Deployment', provider: 'azure-openai', description: 'Enterprise-hosted GPT-4o on Azure.', contextLength: 128000 },
  // AWS Bedrock
  { id: 'anthropic.claude-3-5-sonnet-20241022-v2:0', name: 'Claude 3.5 Sonnet (Bedrock)', provider: 'bedrock', description: 'Managed Anthropic Claude on AWS Bedrock.', contextLength: 200000 },
  { id: 'amazon.nova-pro-v1:0', name: 'Amazon Nova Pro', provider: 'bedrock', description: 'Multimodal Amazon foundation model.', contextLength: 300000 },
  // Google Vertex AI
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (Vertex AI)', provider: 'vertex-ai', description: 'Enterprise Gemini 2.5 Pro on Google Cloud.', contextLength: 1048576 },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (Vertex AI)', provider: 'vertex-ai', description: 'Enterprise Gemini 2.5 Flash on Google Cloud.', contextLength: 1048576 },
  // Alibaba Qwen
  { id: 'qwen-max', name: 'Qwen Max', provider: 'alibaba-qwen', description: 'Flagship Qwen model for complex reasoning.', contextLength: 131072 },
  { id: 'qwq-32b', name: 'QwQ 32B', provider: 'alibaba-qwen', description: 'Specialized Qwen reasoning model.', contextLength: 131072 },
  { id: 'qwen-coder-plus', name: 'Qwen Coder Plus', provider: 'alibaba-qwen', description: 'Code generation and debugging model.', contextLength: 131072 },
  // Moonshot AI
  { id: 'moonshot-v1-128k', name: 'Moonshot v1 128K', provider: 'moonshot', description: 'Long-context Kimi chat and document model.', contextLength: 131072 },
  // Zhipu GLM
  { id: 'glm-4-plus', name: 'GLM-4 Plus', provider: 'zhipu-glm', description: 'Flagship Zhipu GLM-4 model.', contextLength: 128000 },
  { id: 'glm-4-flash', name: 'GLM-4 Flash', provider: 'zhipu-glm', description: 'Fast low-cost GLM-4 model.', contextLength: 128000 },
  // MiniMax
  { id: 'MiniMax-Text-01', name: 'MiniMax-Text-01', provider: 'minimax', description: 'Ultra-long-context MiniMax foundation model.', contextLength: 1000000 },
  // 01.AI
  { id: 'yi-lightning', name: 'Yi Lightning', provider: 'yi-01ai', description: 'High-speed frontier Yi model.', contextLength: 16384 },
  // Baichuan
  { id: 'Baichuan4', name: 'Baichuan 4', provider: 'baichuan', description: 'Enterprise Baichuan foundation model.', contextLength: 32768 },
  // AI21 Labs
  { id: 'jamba-1.5-large', name: 'Jamba 1.5 Large', provider: 'ai21', description: '256K context hybrid SSM-Transformer model.', contextLength: 262144 },
  { id: 'jamba-1.5-mini', name: 'Jamba 1.5 Mini', provider: 'ai21', description: 'Fast 256K context enterprise model.', contextLength: 262144 },
  // Novita AI
  { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1 (Novita)', provider: 'novita', description: 'Serverless DeepSeek R1 on Novita AI.', contextLength: 65536 },
  // DeepInfra
  { id: 'meta-llama/Llama-3.3-70B-Instruct', name: 'Llama 3.3 70B (DeepInfra)', provider: 'deepinfra', description: 'Fast serverless Llama 3.3 70B.', contextLength: 131072 },
  // Hyperbolic
  { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek V3 (Hyperbolic)', provider: 'hyperbolic', description: 'High-throughput DeepSeek V3.', contextLength: 65536 },
  // Featherless AI
  { id: 'meta-llama/Llama-3.3-70B-Instruct', name: 'Llama 3.3 70B (Featherless)', provider: 'featherless', description: 'Serverless Llama 3.3 on Featherless.', contextLength: 131072 },
  // Lepton AI
  { id: 'llama3-3-70b', name: 'Llama 3.3 70B (Lepton)', provider: 'lepton', description: 'Low-latency Llama 3.3 on Lepton AI.', contextLength: 131072 },
  // Upstage
  { id: 'solar-pro', name: 'Solar Pro', provider: 'upstage', description: 'Flagship Upstage enterprise model.', contextLength: 32768 },
];

export function providerLogoUrl(provider: AiProviderId): string {
  const domain = AI_MODEL_PROVIDERS.find((item) => item.id === provider)?.domain ?? 'openai.com';
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

export function formatModelContext(tokens: number): string {
  if (!tokens) return 'Chat model';
  if (tokens >= 1000000) return `${(tokens / 1048576).toFixed(0)}M token context`;
  return `${Math.round(tokens / 1000)}K token context`;
}
