import { ParseError } from "./types.js";
export function detectFormat(filename, content) {
    const lower = filename.toLowerCase();
    if (lower.endsWith(".arb"))
        return "arb";
    if (lower.endsWith(".json")) {
        try {
            const parsed = JSON.parse(content);
            if (parsed && typeof parsed === "object" && ("@@locale" in parsed || Object.keys(parsed).some((k) => k.startsWith("@")))) {
                return "arb";
            }
        }
        catch {
            // fall through to json, parser will throw a clearer error
        }
        return "json";
    }
    if (lower.endsWith(".yaml") || lower.endsWith(".yml"))
        return "yaml";
    if (lower.endsWith(".strings"))
        return "ios-strings";
    if (lower.endsWith(".xml"))
        return "android-xml";
    if (lower.endsWith(".po") || lower.endsWith(".pot"))
        return "po";
    throw new ParseError(`Unsupported file type for ${filename}. Use JSON, YAML, .strings, strings.xml, .po, or .arb.`);
}
export function outputFilename(filename, format, targetLang) {
    if (format === "android-xml") {
        return filename.replace(/\\/g, "/").split("/").pop() || "strings.xml";
    }
    const base = filename.replace(/\\/g, "/").split("/").pop() || filename;
    const dot = base.lastIndexOf(".");
    if (dot === -1)
        return `${base}.${targetLang}`;
    const name = base.slice(0, dot);
    const ext = base.slice(dot);
    if (format === "arb") {
        const stripped = name.replace(/_[A-Za-z]{2}(?:[_-][A-Za-z]+)?$/, "");
        return `${stripped}_${targetLang.replace("-", "_")}${ext}`;
    }
    return `${name}.${targetLang}${ext}`;
}
