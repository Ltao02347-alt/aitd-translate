import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { ParseError } from "./types.js";
function flatten(value, prefix, entries) {
    if (typeof value === "string") {
        entries.push({ key: prefix || "$", value });
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            flatten(item, prefix ? `${prefix}.${index}` : String(index), entries);
        });
        return;
    }
    if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
            flatten(child, prefix ? `${prefix}.${key}` : key, entries);
        }
    }
}
function setPath(root, path, next) {
    if (path === "$")
        return;
    setAt(root, path, next);
}
function setAt(current, remaining, next) {
    if (Array.isArray(current)) {
        const dot = remaining.indexOf(".");
        const head = dot === -1 ? remaining : remaining.slice(0, dot);
        const index = Number(head);
        if (!Number.isInteger(index) || index < 0 || index >= current.length)
            return;
        if (dot === -1) {
            current[index] = next;
            return;
        }
        setAt(current[index], remaining.slice(dot + 1), next);
        return;
    }
    if (!current || typeof current !== "object")
        return;
    const keys = Object.keys(current).sort((a, b) => b.length - a.length);
    for (const key of keys) {
        if (remaining === key) {
            current[key] = next;
            return;
        }
        if (remaining.startsWith(`${key}.`)) {
            setAt(current[key], remaining.slice(key.length + 1), next);
            return;
        }
    }
}
export function parseJsonFile(filename, content) {
    let data;
    try {
        data = JSON.parse(content);
    }
    catch {
        throw new ParseError(`${filename} is not valid JSON`);
    }
    if (typeof data === "string") {
        throw new ParseError(`${filename} must be a JSON object or array of strings`);
    }
    const entries = [];
    flatten(data, "", entries);
    if (entries.length === 0) {
        throw new ParseError(`${filename} has no string values to translate`);
    }
    return {
        format: "json",
        filename,
        entries,
        serialize(translations) {
            const clone = JSON.parse(JSON.stringify(data));
            if (typeof clone === "string")
                return JSON.stringify(translations["$"] ?? clone, null, 2) + "\n";
            for (const entry of entries) {
                const next = translations[entry.key];
                if (typeof next === "string")
                    setPath(clone, entry.key, next);
            }
            return `${JSON.stringify(clone, null, 2)}\n`;
        },
    };
}
export function parseYamlFile(filename, content) {
    let data;
    try {
        data = parseYaml(content);
    }
    catch {
        throw new ParseError(`${filename} is not valid YAML`);
    }
    if (data == null || typeof data !== "object") {
        throw new ParseError(`${filename} must be a YAML mapping or sequence of strings`);
    }
    const entries = [];
    flatten(data, "", entries);
    if (entries.length === 0) {
        throw new ParseError(`${filename} has no string values to translate`);
    }
    return {
        format: "yaml",
        filename,
        entries,
        serialize(translations) {
            const clone = parseYaml(JSON.stringify(data));
            for (const entry of entries) {
                const next = translations[entry.key];
                if (typeof next === "string")
                    setPath(clone, entry.key, next);
            }
            return stringifyYaml(clone, { lineWidth: 0 });
        },
    };
}
export function parseArbFile(filename, content) {
    let data;
    try {
        data = JSON.parse(content);
    }
    catch {
        throw new ParseError(`${filename} is not valid ARB/JSON`);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ParseError(`${filename} must be an ARB object`);
    }
    const entries = [];
    for (const [key, value] of Object.entries(data)) {
        if (key.startsWith("@"))
            continue;
        if (typeof value === "string")
            entries.push({ key, value });
    }
    if (entries.length === 0) {
        throw new ParseError(`${filename} has no ARB strings to translate`);
    }
    return {
        format: "arb",
        filename,
        entries,
        serialize(translations, targetLang) {
            const clone = {};
            for (const [key, value] of Object.entries(data)) {
                if (key === "@@locale") {
                    clone[key] = targetLang.replace("-", "_");
                }
                else if (!key.startsWith("@") && typeof value === "string" && translations[key] != null) {
                    clone[key] = translations[key];
                }
                else {
                    clone[key] = value;
                }
            }
            if (!("@@locale" in clone))
                clone["@@locale"] = targetLang.replace("-", "_");
            return `${JSON.stringify(clone, null, 2)}\n`;
        },
    };
}
