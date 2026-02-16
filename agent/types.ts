import { z } from "zod";

export const ToolLogSchema = z.object({
  name: z.string(),
  args: z.any(),
  ok: z.boolean(),
  result: z.any().optional(),
  error: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
});

export const DevReviewSchema = z.object({
  summary: z.string(),
  issues: z.array(
    z.object({
      severity: z.enum(["low", "medium", "high"]),
      title: z.string(),
      details: z.string(),
      suggestion: z.string(),
    })
  ).min(1),
  quickWins: z.array(z.string()).min(1),
});

export type DevReview = z.infer<typeof DevReviewSchema>;

export const DevReviewPayloadSchema = z.object({
  kind: z.literal("dev_review"),
  data: DevReviewSchema,
});

export const AgentOutputSchema = z.object({
  answer: z.string(),
  usedTools: z.array(ToolLogSchema),
  confidence: z.number().min(0).max(1),

  payload: DevReviewPayloadSchema.optional(),
});

export type AgentOutput = z.infer<typeof AgentOutputSchema>;

