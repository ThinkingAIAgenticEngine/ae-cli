import { z } from "zod";

const word = z.string().min(1).max(120);
const condition = z.object({ field: word, value: word }).strict();
export const businessScope = z
  .object({
    labels: z.record(word, z.string().trim().min(1).max(240)).optional(),
    grain: z.array(word).max(24),
    timeField: word,
    from: word,
    until: word,
    offset: z.number().finite().optional(),
    filters: z.array(condition).max(24),
    measures: z
      .array(
        z
          .object({
            key: word,
            op: z.enum(["distinct", "count", "sum", "mean"]),
            field: word,
            where: condition.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();
export const readingScope = z
  .object({
    readAt: z.iso.datetime(),
    watermark: z.string().max(60).nullable(),
    rows: z.number().int().nonnegative(),
    complete: z.boolean(),
    recordSet: z.literal(true).optional(),
    recordOrigin: z
      .strictObject({
        tableId: z.string().min(1).max(191),
        sceneId: word,
        tableName: word,
        fields: z.array(word).min(1),
      })
      .optional(),
    publicWeb: z.literal(true).optional(),
    webProjection: z
      .strictObject({
        aiRows: z.array(z.number().int().min(1).max(500)).max(500),
        omitted: z.array(z.number().int().min(1).max(500)).max(500),
      })
      .optional(),
    analysisOrigin: z
      .discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("warehouse-sql"),
          projectId: z.number().int().positive(),
          tableRef: z.string().min(1).max(1000),
          scope: z.string().length(64),
        }),
        z.strictObject({
          kind: z.literal("ae-report"),
          projectId: z.number().int().positive(),
          reportId: z.number().int().positive(),
          scope: z.string().length(64),
        }),
      ])
      .optional(),
    business: businessScope.optional(),
    revision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
