import { detectFormat, outputFilename } from "./detect.js";
import { parseAndroidXmlFile } from "./android-xml.js";
import { parseIosStringsFile } from "./ios-strings.js";
import { parsePoFile } from "./po.js";
import { parseArbFile, parseJsonFile, parseYamlFile } from "./structured.js";
import { ParseError } from "./types.js";
export { ParseError } from "./types.js";
export { detectFormat, outputFilename } from "./detect.js";
export function decodeUpload(buffer) {
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
        return buffer.subarray(2).toString("utf16le");
    }
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
        const swapped = Buffer.alloc(buffer.length - 2);
        for (let i = 2; i + 1 < buffer.length; i += 2) {
            swapped[i - 2] = buffer[i + 1];
            swapped[i - 1] = buffer[i];
        }
        return swapped.toString("utf16le");
    }
    return buffer.toString("utf8").replace(/^\uFEFF/, "");
}
export function parseLocalizationFile(filename, content) {
    const format = detectFormat(filename, content);
    return parseByFormat(format, filename, content);
}
export function parseByFormat(format, filename, content) {
    switch (format) {
        case "json":
            return parseJsonFile(filename, content);
        case "yaml":
            return parseYamlFile(filename, content);
        case "arb":
            return parseArbFile(filename, content);
        case "ios-strings":
            return parseIosStringsFile(filename, content);
        case "android-xml":
            return parseAndroidXmlFile(filename, content);
        case "po":
            return parsePoFile(filename, content);
        default:
            throw new ParseError(`Unsupported format for ${filename}`);
    }
}
export function serializeParsedFile(parsed, translations, targetLang) {
    return {
        filename: outputFilename(parsed.filename, parsed.format, targetLang),
        content: parsed.serialize(translations, targetLang),
    };
}
