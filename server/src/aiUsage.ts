import type { DatabaseSync } from 'node:sqlite';

export interface AiUsageSnapshot {
  tokensUsed: number;
  costUsd: number;
  tokenLimit: number;
  costLimitUsd: number;
  costPer1kTokens: number;
  allowed: boolean;
}

export interface AiUsageEntry {
  userId: string;
  provider: string;
  model?: string;
  promptChars: number;
  completionChars: number;
}

/**
 * Daily per-user AI ledger. Token counts are estimated at four characters per
 * token, which works across hosted providers, Ollama and the local fallback
 * without trusting provider-specific response shapes.
 */
export class AiUsageStore {
  constructor(private db: DatabaseSync) {}

  private limits() {
    const tokens = Number(process.env.AI_DAILY_TOKEN_LIMIT ?? 200_000);
    const cost = Number(process.env.AI_DAILY_COST_LIMIT_USD ?? 5);
    const rate = Number(process.env.AI_COST_PER_1K_TOKENS ?? 0.002);
    return {
      tokenLimit: Number.isFinite(tokens) ? tokens : 200_000,
      costLimitUsd: Number.isFinite(cost) ? cost : 5,
      costPer1kTokens: Number.isFinite(rate) ? rate : 0.002,
    };
  }

  record(entry: AiUsageEntry): void {
    const promptTokens = Math.ceil(Math.max(0, entry.promptChars) / 4);
    const completionTokens = Math.ceil(Math.max(0, entry.completionChars) / 4);
    const { costPer1kTokens } = this.limits();
    const costUsd = ((promptTokens + completionTokens) / 1000) * costPer1kTokens;
    this.db
      .prepare(
        `INSERT INTO ai_usage
           (user_id, provider, model, prompt_tokens, completion_tokens, cost_usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.userId,
        entry.provider,
        entry.model ?? null,
        promptTokens,
        completionTokens,
        costUsd,
        new Date().toISOString()
      );
  }

  snapshot(userId: string): AiUsageSnapshot {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const row = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens,
           COALESCE(SUM(cost_usd), 0) AS cost
         FROM ai_usage WHERE user_id = ? AND created_at >= ?`
      )
      .get(userId, start.toISOString()) as { tokens: number; cost: number };

    const { tokenLimit, costLimitUsd, costPer1kTokens } = this.limits();
    const tokensUsed = Number(row.tokens);
    const costUsd = Number(row.cost);
    return {
      tokensUsed,
      costUsd,
      tokenLimit,
      costLimitUsd,
      costPer1kTokens,
      allowed: tokensUsed < tokenLimit && costUsd < costLimitUsd,
    };
  }
}
