import { ParseError } from "./types.js";
function decodeStringsBuffer(content) {
    return content.replace(/^\uFEFF/, "");
}
function unescapeIos(value) {
    return value.replace(/\\(U[0-9a-fA-F]{4}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[nrt"'\\0])/g, (full, body) => {
        if (body === "n")
            return "\n";
        if (body === "r")
            return "\r";
        if (body === "t")
            return "\t";
        if (body === '"')
            return '"';
        if (body === "'")
            return "'";
        if (body === "\\")
            return "\\";
        if (body === "0")
            return "\0";
        if (body.startsWith("U") || body.startsWith("u")) {
            return String.fromCharCode(parseInt(body.slice(1), 16));
        }
        if (body.startsWith("x")) {
            return String.fromCharCode(parseInt(body.slice(1), 16));
        }
        return full;
    });
}
function escapeIos(value) {
    return value
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n")
        .replace(/\r/g, "\\r")
        .replace(/\t/g, "\\t");
}
function parseQuoted(text, start) {
    if (text[start] !== '"')
        return null;
    let i = start + 1;
    let raw = "";
    while (i < text.length) {
        const ch = text[i];
        if (ch === "\\") {
            raw += ch + (text[i + 1] ?? "");
            i += 2;
            continue;
        }
        if (ch === '"') {
            return { value: unescapeIos(raw), end: i + 1 };
        }
        raw += ch;
        i += 1;
    }
    return null;
}
function tokenize(content) {
    const tokens = [];
    let i = 0;
    let rawStart = 0;
    const flushRaw = (end) => {
        if (end > rawStart)
            tokens.push({ type: "raw", raw: content.slice(rawStart, end) });
    };
    while (i < content.length) {
        if (content.startsWith("/*", i)) {
            const end = content.indexOf("*/", i + 2);
            i = end === -1 ? content.length : end + 2;
            continue;
        }
        if (content.startsWith("//", i)) {
            const end = content.indexOf("\n", i + 2);
            i = end === -1 ? content.length : end;
            continue;
        }
        if (content[i] === '"') {
            const key = parseQuoted(content, i);
            if (!key)
                break;
            let j = key.end;
            while (j < content.length && /\s/.test(content[j]))
                j += 1;
            if (content[j] !== "=") {
                i += 1;
                continue;
            }
            j += 1;
            while (j < content.length && /\s/.test(content[j]))
                j += 1;
            const value = parseQuoted(content, j);
            if (!value) {
                i += 1;
                continue;
            }
            j = value.end;
            while (j < content.length && /\s/.test(content[j]))
                j += 1;
            if (content[j] === ";")
                j += 1;
            flushRaw(i);
            tokens.push({
                type: "pair",
                raw: content.slice(i, j),
                key: key.value,
                value: value.value,
            });
            i = j;
            rawStart = j;
            continue;
        }
        i += 1;
    }
    flushRaw(content.length);
    return tokens;
}
export function parseIosStringsFile(filename, content) {
    const text = decodeStringsBuffer(content);
    const tokens = tokenize(text);
    const entries = [];
    const seen = new Map();
    for (const token of tokens) {
        if (token.type !== "pair" || token.key == null || token.value == null)
            continue;
        const count = seen.get(token.key) ?? 0;
        seen.set(token.key, count + 1);
        const key = count === 0 ? token.key : `${token.key}#${count + 1}`;
        entries.push({ key, value: token.value });
    }
    if (entries.length === 0) {
        throw new ParseError(`${filename} has no .strings entries`);
    }
    return {
        format: "ios-strings",
        filename,
        entries,
        serialize(translations) {
            const seenKeys = new Map();
            return tokens
                .map((token) => {
                if (token.type !== "pair" || token.key == null)
                    return token.raw;
                const count = seenKeys.get(token.key) ?? 0;
                seenKeys.set(token.key, count + 1);
                const key = count === 0 ? token.key : `${token.key}#${count + 1}`;
                const next = translations[key] ?? token.value ?? "";
                return `"${escapeIos(token.key)}" = "${escapeIos(next)}";`;
            })
                .join("");
        },
    };
}
