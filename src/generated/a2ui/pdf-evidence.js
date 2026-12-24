import { z } from "zod";

export const pdfEvidenceSchema = z
  .object({
    page: z.number().int().min(1).max(10000),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    quote: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();
