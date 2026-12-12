import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { findLeads, type SearchInput } from "./leads.server";

const weightsSchema = z
  .object({
    budget: z.number().min(0).max(1).default(0.25),
    recency: z.number().min(0).max(1).default(0.25),
    competition: z.number().min(0).max(1).default(0.25),
    country: z.number().min(0).max(1).default(0.25),
  })
  .optional();

export const searchLeads = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        service: z.string().trim().min(2).max(200),
        keywords: z.string().trim().max(200),
        sources: z
          .array(
            z.enum([
              "linkedin",
              "reddit",
              "x",
              "forums",
              "facebook",
              "github",
              "upwork",
              "freelancer",
              "contra",
              "web",
              "r_github",
              "r_youtube",
              "r_bilibili",
              "r_reddit",
              "r_twitter",
              "r_linkedin",
              "r_xhs",
              "r_boss",
            ]),
          )
          .max(14),
        country: z.string().trim().max(60).default(""),
        historyUrls: z.array(z.string().url()).max(1000).optional(),
        weights: weightsSchema,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const input: SearchInput = {
      service: data.service,
      keywords: data.keywords,
      sources: data.sources,
      country: data.country,
      historyUrls: data.historyUrls ?? [],
      ...(data.weights ? { weights: data.weights } : {}),
    };
    return findLeads(input);
  });
