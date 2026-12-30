import { ParseError, type ParsedEntry, type ParsedFile } from "./types.js";

interface PoEntry {
  comments: string;
  msgctxt?: string;
  msgid: string;
  msgidPlural?: string;
  msgstr: string[];
  raw: string;
}

function unescapePo(value: string): string {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\r/g, "\r")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function escapePo(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    .replace(/\r/g, "\\r");
}

function parseQuotedLines(block: string, keyword: string): string | undefined {
  const lines = block.split(/\n/);
  const start = lines.findIndex((line) => line.startsWith(keyword));
  if (start === -1) return undefined;
  const first = lines[start].slice(keyword.length).trim();
  const parts: string[] = [];
  const firstMatch = first.match(/^"(.*)"$/);
  if (firstMatch) parts.push(firstMatch[1]);
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('"')) break;
    const match = line.match(/^"(.*)"$/);
    if (match) parts.push(match[1]);
  }
  return unescapePo(parts.join(""));
}

function parseMsgstr(block: string): string[] {
  const values: string[] = [];
  const plural = [...block.matchAll(/^msgstr\[(\d+)\]\s*"(.*)"\s*$/gm)];
  if (plural.length > 0) {
    const max = Math.max(...plural.map((m) => Number(m[1])));
    for (let i = 0; i <= max; i += 1) values[i] = "";
    const lines = block.split(/\n/);
    let current: number | null = null;
    for (const line of lines) {
      const start = line.match(/^msgstr\[(\d+)\]\s*"(.*)"\s*$/);
      if (start) {
        current = Number(start[1]);
        values[current] = start[2];
        continue;
      }
      if (current != null && line.trim().startsWith('"')) {
        const cont = line.trim().match(/^"(.*)"$/);
        if (cont) values[current] += cont[1];
      } else if (line.trim() && !line.startsWith("#")) {
        current = null;
      }
    }
    return values.map((v) => unescapePo(v ?? ""));
  }
  const single = parseQuotedLines(block, "msgstr");
  return [single ?? ""];
}

function splitPo(content: string): string[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  return normalized.split(/\n{2,}/).filter((block) => block.trim().length > 0);
}

function entryKey(entry: PoEntry, pluralIndex?: number): string {
  const ctx = entry.msgctxt ? `${entry.msgctxt}\u0004` : "";
  if (pluralIndex == null) return `${ctx}${entry.msgid}`;
  return `${ctx}${entry.msgid}[${pluralIndex}]`;
}

export function parsePoFile(filename: string, content: string): ParsedFile {
  const blocks = splitPo(content);
  if (blocks.length === 0) throw new ParseError(`${filename} is empty`);

  const parsed: PoEntry[] = blocks.map((block) => {
    const comments = block
      .split("\n")
      .filter((line) => line.startsWith("#"))
      .join("\n");
    return {
      comments,
      msgctxt: parseQuotedLines(block, "msgctxt"),
      msgid: parseQuotedLines(block, "msgid") ?? "",
      msgidPlural: parseQuotedLines(block, "msgid_plural"),
      msgstr: parseMsgstr(block),
      raw: block,
    };
  });

  const entries: ParsedEntry[] = [];
  for (const entry of parsed) {
    if (!entry.msgid) continue; // header
    if (entry.msgidPlural != null) {
      entries.push({ key: entryKey(entry, 0), value: entry.msgid });
      const pluralForms = Math.max(entry.msgstr.length, 2);
      for (let i = 1; i < pluralForms; i += 1) {
        entries.push({ key: entryKey(entry, i), value: entry.msgidPlural });
      }
    } else {
      entries.push({ key: entryKey(entry), value: entry.msgid });
    }
  }

  if (entries.length === 0) {
    throw new ParseError(`${filename} has no msgid entries to translate`);
  }

  return {
    format: "po",
    filename,
    entries,
    serialize(translations) {
      const rendered = parsed.map((entry) => {
        if (!entry.msgid) {
          // Keep header, but mark charset if present.
          return entry.raw;
        }
        const lines: string[] = [];
        if (entry.comments) lines.push(entry.comments);
        if (entry.msgctxt != null) lines.push(`msgctxt "${escapePo(entry.msgctxt)}"`);
        lines.push(`msgid "${escapePo(entry.msgid)}"`);
        if (entry.msgidPlural != null) {
          lines.push(`msgid_plural "${escapePo(entry.msgidPlural)}"`);
          const count = Math.max(entry.msgstr.length, 2);
          for (let i = 0; i < count; i += 1) {
            const key = entryKey(entry, i);
            const next = translations[key] ?? (i === 0 ? entry.msgid : entry.msgidPlural);
            lines.push(`msgstr[${i}] "${escapePo(next)}"`);
          }
        } else {
          const next = translations[entryKey(entry)] ?? entry.msgid;
          lines.push(`msgstr "${escapePo(next)}"`);
        }
        return lines.join("\n");
      });
      return `${rendered.join("\n\n")}\n`;
    },
  };
}
