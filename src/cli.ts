import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { detectFormat, parseLocalizationFile, serializeParsedFile } from "./parsers/index.js";

const CONFIG_NAME = "aitd-translate.json";
const LOCK_NAME = ".aitd-translate-lock.json";

interface CliConfig {
  apiUrl: string;
  sourceLocale: string;
  targetLocales: string[];
  format: string;
  sources: string[];
  outputs: Record<string, string>;
}

interface LockFile {
  sources: Record<string, string>;
}

const USAGE = `Usage:
  aitd-translate init
  aitd-translate push [--config aitd-translate.json] [--max-cost 2.50]
  aitd-translate translate [--config aitd-translate.json] [--max-cost 2.50]
  aitd-translate status [jobId]

Environment:
  AITD_API_TOKEN   Account API token (create one at https://translate.aitokendepot.com/account/tokens)
  AITD_API_URL     API origin (default https://translate.aitokendepot.com)`;

function usage(): never {
  console.error(USAGE);
  process.exit(1);
}

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

function hashText(text: string): string {
  return createHash("sha256").update(text.normalize("NFC")).digest("hex");
}

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git" || entry === ".next") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function matchGlob(pattern: string, file: string): boolean {
  const normalized = file.replace(/\\/g, "/");
  const escaped = pattern
    .replace(/\\/g, "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "§§")
    .replace(/\*/g, "[^/]*")
    .replace(/§§/g, ".*");
  return new RegExp(`^${escaped}$`).test(normalized);
}

function expandSources(patterns: string[]): string[] {
  const all = walk(process.cwd()).map((file) => relative(process.cwd(), file).replace(/\\/g, "/"));
  const matched = new Set<string>();
  for (const pattern of patterns) {
    if (!pattern.includes("*") && existsSync(pattern)) {
      matched.add(pattern.replace(/\\/g, "/"));
      continue;
    }
    for (const file of all) {
      if (matchGlob(pattern, file)) matched.add(file);
    }
  }
  return [...matched].sort();
}

function detectProject(): { sources: string[]; format: string; sourceLocale: string } {
  const candidates = [
    "locales/en.json",
    "locale/en.json",
    "i18n/en.json",
    "src/locales/en.json",
    "en.json",
    "locales/en.yaml",
    "Localizable.strings",
    "en.lproj/Localizable.strings",
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const content = readFileSync(candidate, "utf8");
      return { sources: [candidate], format: detectFormat(candidate, content), sourceLocale: "en" };
    }
  }
  const files = walk(process.cwd())
    .map((file) => relative(process.cwd(), file).replace(/\\/g, "/"))
    .filter((file) => /\.(json|ya?ml|strings|xml|po|pot|arb)$/i.test(file));
  if (files[0]) {
    const content = readFileSync(files[0], "utf8");
    return { sources: [files[0]], format: detectFormat(files[0], content), sourceLocale: "en" };
  }
  return { sources: ["locales/en.json"], format: "json", sourceLocale: "en" };
}

function outputPattern(source: string, locale: string, sourceLocale: string): string {
  const parts = source.replace(/\\/g, "/").split("/");
  const base = parts.pop() || source;
  const ext = extname(base);
  const name = ext ? base.slice(0, -ext.length) : base;
  let next = `${name}.${locale}${ext}`;
  if (name === sourceLocale) next = `${locale}${ext}`;
  else if (name.startsWith(`${sourceLocale}.`)) next = `${locale}${name.slice(sourceLocale.length)}${ext}`;
  parts.push(next);
  return parts.join("/");
}

function loadConfig(path: string): CliConfig {
  if (!existsSync(path)) {
    throw new Error(`Missing ${path}. Run aitd-translate init first.`);
  }
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<CliConfig>;
  return {
    apiUrl: (process.env.AITD_API_URL || parsed.apiUrl || "https://translate.aitokendepot.com").replace(/\/$/, ""),
    sourceLocale: parsed.sourceLocale || "en",
    targetLocales: parsed.targetLocales || ["ja"],
    format: parsed.format || "json",
    sources: parsed.sources || ["locales/en.json"],
    outputs: parsed.outputs || {},
  };
}

function loadLock(): LockFile {
  if (!existsSync(LOCK_NAME)) return { sources: {} };
  return JSON.parse(readFileSync(LOCK_NAME, "utf8")) as LockFile;
}

function token(): string {
  const value = process.env.AITD_API_TOKEN || process.env.AITD_TRANSLATE_TOKEN;
  if (!value) throw new Error("Set AITD_API_TOKEN to an account API token.");
  return value;
}

async function api(config: CliConfig, path: string, init: RequestInit = {}) {
  const response = await fetch(`${config.apiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token()}`,
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!response.ok) {
    const message = (data as { error?: string }).error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

async function initCommand() {
  const detected = detectProject();
  const config: CliConfig = {
    apiUrl: process.env.AITD_API_URL || "https://translate.aitokendepot.com",
    sourceLocale: detected.sourceLocale,
    targetLocales: ["ja"],
    format: detected.format,
    sources: detected.sources,
    outputs: Object.fromEntries(
      detected.sources.map((source) => ["ja", outputPattern(source, "ja", detected.sourceLocale)]),
    ),
  };
  writeFileSync(CONFIG_NAME, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`Wrote ${CONFIG_NAME}`);
  console.log(`Detected format: ${detected.format}`);
  console.log(`Source files: ${detected.sources.join(", ")}`);
}

function targetPath(config: CliConfig, source: string, locale: string): string {
  const mapped = config.outputs[locale];
  if (mapped && config.sources.length === 1) return mapped;
  if (mapped && mapped.includes("{locale}")) return mapped.replace("{locale}", locale);
  return outputPattern(source, locale, config.sourceLocale);
}

async function pushCommand(args: string[]) {
  const config = loadConfig(argValue(args, "--config") || CONFIG_NAME);
  const maxCost = argValue(args, "--max-cost");
  const sources = expandSources(config.sources);
  if (sources.length === 0) throw new Error("No source files matched the config globs.");

  const lock = loadLock();
  const nextLock: LockFile = { sources: { ...lock.sources } };
  const changedFiles: Array<{ filename: string; content: string; sourcePath: string }> = [];
  const parsedSources = sources.map((sourcePath) => {
    const content = readFileSync(sourcePath, "utf8");
    const parsed = parseLocalizationFile(sourcePath, content);
    return { sourcePath, content, parsed };
  });

  for (const file of parsedSources) {
    const delta: Record<string, string> = {};
    for (const entry of file.parsed.entries) {
      const lockKey = `${file.sourcePath}:::${entry.key}`;
      const digest = hashText(entry.value);
      const missingTarget = config.targetLocales.some((locale) => !existsSync(targetPath(config, file.sourcePath, locale)));
      if (lock.sources[lockKey] !== digest || missingTarget) {
        delta[entry.key] = entry.value;
      }
      nextLock.sources[lockKey] = digest;
    }
    if (Object.keys(delta).length > 0) {
      const filename = `${file.sourcePath.replace(/[\\/]/g, "__")}.delta.json`;
      changedFiles.push({
        filename,
        content: `${JSON.stringify(delta, null, 2)}\n`,
        sourcePath: file.sourcePath,
      });
    }
  }

  if (changedFiles.length === 0) {
    console.log("No new or changed strings.");
    return;
  }

  console.log(`Uploading ${changedFiles.length} file(s) with new or changed strings.`);
  const quoted = (await api(config, "/api/v1/jobs", {
    method: "POST",
    body: JSON.stringify({
      sourceLang: config.sourceLocale,
      targetLangs: config.targetLocales,
      files: changedFiles.map((file) => ({ filename: file.filename, content: file.content })),
    }),
  })) as {
    job: { id: string; priceMicro: number; billableWordCount: number; tmWordCount: number };
    quote: { priceUsd: number };
  };

  console.log(
    `Quote: $${quoted.quote.priceUsd.toFixed(4)} (${quoted.job.billableWordCount} billable words, ${quoted.job.tmWordCount} reused from translation memory)`,
  );
  if (maxCost != null && quoted.quote.priceUsd > Number(maxCost)) {
    throw new Error(`Quoted price $${quoted.quote.priceUsd.toFixed(4)} exceeds --max-cost ${maxCost}.`);
  }

  const started = (await api(config, `/api/v1/jobs/${quoted.job.id}/start`, {
    method: "POST",
    body: JSON.stringify(maxCost != null ? { maxCostUsd: Number(maxCost) } : {}),
  })) as { job: { id: string; status: string } };

  let status = started.job.status;
  const jobId = quoted.job.id;
  for (let i = 0; i < 120 && status !== "completed" && status !== "failed"; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const poll = (await api(config, `/api/v1/jobs/${jobId}`)) as { job: { status: string; error?: string } };
    status = poll.job.status;
    if (status === "failed") throw new Error(poll.job.error || "The job failed");
  }
  if (status !== "completed") throw new Error("Timed out waiting for the translation job");

  const payload = (await api(config, `/api/v1/jobs/${jobId}/strings`)) as {
    strings: Array<{ filename: string; key: string; translations: Record<string, string> }>;
  };

  for (const file of parsedSources) {
    const deltaName = `${file.sourcePath.replace(/[\\/]/g, "__")}.delta.json`;
    for (const locale of config.targetLocales) {
      const outPath = targetPath(config, file.sourcePath, locale);
      const existing = existsSync(outPath) ? parseLocalizationFile(outPath, readFileSync(outPath, "utf8")) : null;
      const translations: Record<string, string> = {};
      if (existing) {
        for (const entry of existing.entries) translations[entry.key] = entry.value;
      }
      for (const row of payload.strings) {
        if (row.filename === deltaName && row.translations[locale]) {
          translations[row.key] = row.translations[locale];
        }
      }
      mkdirSync(dirname(resolve(outPath)), { recursive: true });
      const serialized = serializeParsedFile(file.parsed, translations, locale);
      writeFileSync(outPath, serialized.content);
      console.log(`Wrote ${outPath}`);
    }
  }

  writeFileSync(LOCK_NAME, `${JSON.stringify(nextLock, null, 2)}\n`);
  writeFileSync(".aitd-translate-state.json", `${JSON.stringify({ jobId }, null, 2)}\n`);
  console.log(`Job ${jobId} completed.`);
}

async function statusCommand(args: string[]) {
  const config = loadConfig(argValue(args, "--config") || CONFIG_NAME);
  const jobId =
    args.find((arg) => !arg.startsWith("-") && arg !== "status") ||
    (existsSync(".aitd-translate-state.json")
      ? (JSON.parse(readFileSync(".aitd-translate-state.json", "utf8")) as { jobId?: string }).jobId
      : undefined);
  if (!jobId) {
    const list = (await api(config, "/api/v1/jobs")) as { jobs: Array<{ id: string; status: string }> };
    if (list.jobs.length === 0) {
      console.log("No jobs yet.");
      return;
    }
    for (const job of list.jobs) console.log(`${job.id}  ${job.status}`);
    return;
  }
  const payload = (await api(config, `/api/v1/jobs/${jobId}`)) as {
    job: { id: string; status: string; priceMicro: number; chargedMicro: number };
  };
  console.log(`${payload.job.id}  ${payload.job.status}  quoted $${(payload.job.priceMicro / 1_000_000).toFixed(4)}`);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return;
  }
  if (!command) usage();
  if (command === "init") return initCommand();
  if (command === "push" || command === "translate") return pushCommand(args);
  if (command === "status") return statusCommand(args);
  usage();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
