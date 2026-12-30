import { ParseError } from "./types.js";
function decodeXml(value) {
    return value
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&amp;/g, "&")
        .replace(/\\'/g, "'")
        .replace(/\\"/g, '"')
        .replace(/\\n/g, "\n");
}
function encodeXmlPreservingTags(value) {
    let out = "";
    let i = 0;
    while (i < value.length) {
        if (value[i] === "<") {
            const end = value.indexOf(">", i);
            if (end !== -1 && /^<\/?[A-Za-z]/.test(value.slice(i, end + 1))) {
                out += value.slice(i, end + 1);
                i = end + 1;
                continue;
            }
        }
        const ch = value[i];
        if (ch === "&")
            out += "&amp;";
        else if (ch === "<")
            out += "&lt;";
        else if (ch === ">")
            out += "&gt;";
        else if (ch === "'")
            out += "\\'";
        else if (ch === '"')
            out += '\\"';
        else if (ch === "\n")
            out += "\\n";
        else
            out += ch;
        i += 1;
    }
    return out;
}
function attr(tag, name) {
    const match = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`));
    return match ? (match[2] ?? match[3] ?? "") : null;
}
export function parseAndroidXmlFile(filename, content) {
    if (!/<resources[\s>]/.test(content) && !/<string[\s>]/.test(content)) {
        throw new ParseError(`${filename} does not look like Android strings.xml`);
    }
    const pieces = [];
    const entries = [];
    const pattern = /<string\b[^>]*>[\s\S]*?<\/string>|<plurals\b[^>]*>[\s\S]*?<\/plurals>|<string-array\b[^>]*>[\s\S]*?<\/string-array>/g;
    let last = 0;
    for (const match of content.matchAll(pattern)) {
        const start = match.index ?? 0;
        if (start > last)
            pieces.push({ raw: content.slice(last, start) });
        const block = match[0];
        if (block.startsWith("<string")) {
            const openEnd = block.indexOf(">") + 1;
            const open = block.slice(0, openEnd);
            const close = "</string>";
            const name = attr(open, "name");
            const translatable = attr(open, "translatable");
            const inner = block.slice(openEnd, block.length - close.length);
            if (!name || translatable === "false") {
                pieces.push({ raw: block });
            }
            else {
                const value = decodeXml(inner);
                pieces.push({ raw: block, key: name, value, open, close });
                entries.push({ key: name, value });
            }
        }
        else if (block.startsWith("<plurals")) {
            const openEnd = block.indexOf(">") + 1;
            const open = block.slice(0, openEnd);
            const name = attr(open, "name") || "plurals";
            pieces.push({ raw: open });
            const inner = block.slice(openEnd, block.length - "</plurals>".length);
            const itemPattern = /<item\b[^>]*>[\s\S]*?<\/item>/g;
            let innerLast = 0;
            for (const item of inner.matchAll(itemPattern)) {
                const itemStart = item.index ?? 0;
                if (itemStart > innerLast)
                    pieces.push({ raw: inner.slice(innerLast, itemStart) });
                const itemBlock = item[0];
                const itemOpenEnd = itemBlock.indexOf(">") + 1;
                const itemOpen = itemBlock.slice(0, itemOpenEnd);
                const quantity = attr(itemOpen, "quantity") || "other";
                const itemInner = itemBlock.slice(itemOpenEnd, itemBlock.length - "</item>".length);
                const key = `${name}.${quantity}`;
                const value = decodeXml(itemInner);
                pieces.push({ raw: itemBlock, key, value, open: itemOpen, close: "</item>" });
                entries.push({ key, value });
                innerLast = itemStart + itemBlock.length;
            }
            if (innerLast < inner.length)
                pieces.push({ raw: inner.slice(innerLast) });
            pieces.push({ raw: "</plurals>" });
        }
        else {
            const openEnd = block.indexOf(">") + 1;
            const open = block.slice(0, openEnd);
            const name = attr(open, "name") || "array";
            pieces.push({ raw: open });
            const inner = block.slice(openEnd, block.length - "</string-array>".length);
            const itemPattern = /<item\b[^>]*>[\s\S]*?<\/item>/g;
            let innerLast = 0;
            let index = 0;
            for (const item of inner.matchAll(itemPattern)) {
                const itemStart = item.index ?? 0;
                if (itemStart > innerLast)
                    pieces.push({ raw: inner.slice(innerLast, itemStart) });
                const itemBlock = item[0];
                const itemOpenEnd = itemBlock.indexOf(">") + 1;
                const itemOpen = itemBlock.slice(0, itemOpenEnd);
                const itemInner = itemBlock.slice(itemOpenEnd, itemBlock.length - "</item>".length);
                const key = `${name}.${index}`;
                const value = decodeXml(itemInner);
                pieces.push({ raw: itemBlock, key, value, open: itemOpen, close: "</item>" });
                entries.push({ key, value });
                innerLast = itemStart + itemBlock.length;
                index += 1;
            }
            if (innerLast < inner.length)
                pieces.push({ raw: inner.slice(innerLast) });
            pieces.push({ raw: "</string-array>" });
        }
        last = start + block.length;
    }
    if (last < content.length)
        pieces.push({ raw: content.slice(last) });
    if (entries.length === 0) {
        throw new ParseError(`${filename} has no translatable Android strings`);
    }
    return {
        format: "android-xml",
        filename,
        entries,
        serialize(translations) {
            return pieces
                .map((piece) => {
                if (!piece.key || piece.open == null || piece.close == null)
                    return piece.raw;
                const next = translations[piece.key] ?? piece.value ?? "";
                return `${piece.open}${encodeXmlPreservingTags(next)}${piece.close}`;
            })
                .join("");
        },
    };
}
