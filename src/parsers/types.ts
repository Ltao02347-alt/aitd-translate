export type FileFormat = "json" | "yaml" | "ios-strings" | "android-xml" | "po" | "arb";

export interface ParsedEntry {
  key: string;
  value: string;
}

export interface ParsedFile {
  format: FileFormat;
  filename: string;
  entries: ParsedEntry[];
  serialize: (translations: Record<string, string>, targetLang: string) => string;
}

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}
