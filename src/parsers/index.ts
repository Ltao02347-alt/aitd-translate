import { detectFormat, outputFilename } from "./detect.js";
import { parseAndroidXmlFile } from "./android-xml.js";
import { parseIosStringsFile } from "./ios-strings.js";
import { parsePoFile } from "./po.js";
import { parseArbFile, parseJsonFile, parseYamlFile } from "./structured.js";
import type { FileFormat, ParsedFile } from "./types.js";
import { ParseError } from "./types.js";

export type { FileFormat, ParsedEntry, ParsedFile } from "./types.js";
export { ParseError } from "./types.js";
export { detectFormat, outputFilename } from "./detect.js";

export function decodeUpload(buffer: Buffer): string {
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

export function parseLocalizationFile(filename: string, content: string): ParsedFile {
  const format = detectFormat(filename, content);
  return parseByFormat(format, filename, content);
}

export function parseByFormat(format: FileFormat, filename: string, content: string): ParsedFile {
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

export function serializeParsedFile(
  parsed: ParsedFile,
  translations: Record<string, string>,
  targetLang: string,
): { filename: string; content: string } {
  return {
    filename: outputFilename(parsed.filename, parsed.format, targetLang),
    content: parsed.serialize(translations, targetLang),
  };
}
