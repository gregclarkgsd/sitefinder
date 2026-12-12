import { isAbsolute, join, normalize } from "node:path";
import { z } from "zod";
import { trustedPipedriveBaseUrl } from "./crm/pipedrive-url.js";

const positiveInteger = z.coerce.number().int().positive();
const nonNegativeInteger = z.coerce.number().int().nonnegative();
const optionalSecret = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().min(1).optional(),
);
const absoluteDirectory = z
  .string()
  .trim()
  .min(1)
  .refine(isAbsolute, {
    message: "RESEARCH_PRIVATE_DATA_DIRECTORY must be an absolute path",
  });

const environmentSchema = z.object({
  RESEARCH_WORKSPACE_ID: z.uuid().optional(),
  RESEARCH_PRIVATE_DATA_DIRECTORY: absoluteDirectory,
  ATTIO_API_TOKEN: optionalSecret,
  PIPEDRIVE_API_TOKEN: optionalSecret,
  PIPEDRIVE_API_DOMAIN: z
    .url()
    .default("https://api.pipedrive.com")
    .transform((value, context) => {
      try {
        return trustedPipedriveBaseUrl(value);
      } catch (error) {
        context.addIssue({
          code: "custom",
          message:
            error instanceof Error
              ? error.message
              : "Invalid Pipedrive API base URL",
        });
        return z.NEVER;
      }
    }),
  COMPANIES_HOUSE_API_KEY: optionalSecret,
  APOLLO_API_KEY: optionalSecret,
  RESEARCH_AGENT_INGEST_URL: z.url().optional(),
  RESEARCH_AGENT_INGEST_TOKEN: optionalSecret,
  RESEARCH_QUEUE_INPUT_MANIFEST: z.string().trim().min(1).optional(),
  RESEARCH_WORKER_ID: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-zA-Z0-9._-]+$/u)
    .optional(),
  CRAWLER_CONTACT_URL: z.url().optional(),
  CRAWLER_MAX_PAGES: positiveInteger.default(12),
  CRAWLER_MAX_PDFS: nonNegativeInteger.default(3),
  CRAWLER_DELAY_MS: positiveInteger.default(800),
  CRAWLER_TIMEOUT_MS: positiveInteger.default(12_000),
});

export interface AppConfig {
  workspaceId?: string;
  privateDataDirectory: string;
  attioToken?: string;
  pipedriveToken?: string;
  pipedriveApiDomain: string;
  companiesHouseApiKey?: string;
  apolloApiKey?: string;
  researchAgentIngestUrl?: string;
  researchAgentIngestToken?: string;
  researchQueueInputManifest?: string;
  researchWorkerId: string;
  crawler: {
    contactUrl: string;
    maxPages: number;
    maxPdfs: number;
    delayMs: number;
    timeoutMs: number;
    userAgent: string;
  };
}

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = environmentSchema.parse(environment);
  const scoped = Boolean(parsed.RESEARCH_WORKSPACE_ID);
  const contactUrl = scoped
    ? requireSecret(parsed.CRAWLER_CONTACT_URL, "CRAWLER_CONTACT_URL")
    : parsed.CRAWLER_CONTACT_URL ?? "https://www.gsdecorating.com/";
  const contact = new URL(contactUrl);
  if (scoped && (contact.protocol !== "https:" || contact.username || contact.password ||
    contact.search || contact.hash || /[\r\n]/u.test(contactUrl))) {
    throw new Error("CRAWLER_CONTACT_URL must be a public HTTPS page without credentials, query or fragment");
  }
  const agent = scoped ? "SiteFinder-Research" : "GSD-Sales-Enrichment";
  return {
    ...(parsed.RESEARCH_WORKSPACE_ID ? { workspaceId: parsed.RESEARCH_WORKSPACE_ID } : {}),
    privateDataDirectory: parsed.RESEARCH_WORKSPACE_ID
      ? join(parsed.RESEARCH_PRIVATE_DATA_DIRECTORY, parsed.RESEARCH_WORKSPACE_ID)
      : normalize(parsed.RESEARCH_PRIVATE_DATA_DIRECTORY),
    ...(parsed.ATTIO_API_TOKEN ? { attioToken: parsed.ATTIO_API_TOKEN } : {}),
    ...(parsed.PIPEDRIVE_API_TOKEN
      ? { pipedriveToken: parsed.PIPEDRIVE_API_TOKEN }
      : {}),
    pipedriveApiDomain: parsed.PIPEDRIVE_API_DOMAIN,
    ...(parsed.COMPANIES_HOUSE_API_KEY
      ? { companiesHouseApiKey: parsed.COMPANIES_HOUSE_API_KEY }
      : {}),
    ...(parsed.APOLLO_API_KEY
      ? { apolloApiKey: parsed.APOLLO_API_KEY }
      : {}),
    ...(parsed.RESEARCH_AGENT_INGEST_URL
      ? { researchAgentIngestUrl: parsed.RESEARCH_AGENT_INGEST_URL }
      : {}),
    ...(parsed.RESEARCH_AGENT_INGEST_TOKEN
      ? { researchAgentIngestToken: parsed.RESEARCH_AGENT_INGEST_TOKEN }
      : {}),
    ...(parsed.RESEARCH_QUEUE_INPUT_MANIFEST
      ? { researchQueueInputManifest: parsed.RESEARCH_QUEUE_INPUT_MANIFEST }
      : {}),
    researchWorkerId: parsed.RESEARCH_WORKER_ID ?? (scoped ? "sitefinder-worker" : "gsd-local-worker"),
    crawler: {
      contactUrl,
      maxPages: parsed.CRAWLER_MAX_PAGES,
      maxPdfs: parsed.CRAWLER_MAX_PDFS,
      delayMs: parsed.CRAWLER_DELAY_MS,
      timeoutMs: parsed.CRAWLER_TIMEOUT_MS,
      userAgent: `${agent}/0.1 (+${scoped ? contact.href : contactUrl})`,
    },
  };
}

export function requireSecret(
  value: string | undefined,
  environmentName: string,
): string {
  if (!value) {
    throw new Error(
      `${environmentName} is required for this read-only command`,
    );
  }
  return value;
}
