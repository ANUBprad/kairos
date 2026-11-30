import mammoth from "mammoth";
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { ValidationError } from "../../types/app-error.js";

/**
 * Bounded Office/spreadsheet extraction limits. These protect worker memory
 * and provider requests; they are not content acceptance rules and never
 * silently truncate a document. Exceeding a limit produces a clear error.
 */
export const OFFICE_MAX_TEXT_CHARS = 500_000;
const MAX_SLIDES = 500;
const MAX_SHEETS = 50;
const MAX_CELLS = 50_000;
const MAX_CSV_ROWS = 20_000;

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: false,
});

export interface OfficeExtraction {
    text: string;
    slideCount?: number;
    sheetNames?: string[];
    rowCount?: number;
}

function assertTextSize(text: string, label: string): void {
    if (text.length > OFFICE_MAX_TEXT_CHARS) {
        throw new ValidationError(
            `${label} contains too much text to index. Split it into smaller documents.`,
            { provider: "GOOGLE_DRIVE", limitChars: OFFICE_MAX_TEXT_CHARS },
        );
    }
}

function parseFailure(label: string, cause?: unknown): ValidationError {
    const error = new ValidationError(
        `The ${label} could not be parsed. Check that the file is valid and not corrupt.`,
        { provider: "GOOGLE_DRIVE", format: label },
    );
    if (cause) Object.assign(error, { cause });
    return error;
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
    if (value === undefined || value === null) return [];
    return Array.isArray(value) ? value : [value];
}

/** Collects text from Office XML `<a:t>`/`<t>` nodes without taking attributes. */
function collectTextNodes(node: unknown, output: string[]): void {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
        for (const item of node) collectTextNodes(item, output);
        return;
    }
    if (typeof node !== "object") return;

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === "t") {
            if (typeof value === "string") output.push(value);
            else if (value && typeof value === "object") {
                const text = (value as Record<string, unknown>)["#text"];
                if (typeof text === "string") output.push(text);
            }
            continue;
        }
        collectTextNodes(value, output);
    }
}

function cleanText(value: string): string {
    return value.replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim();
}

export async function extractDocxText(buffer: Buffer): Promise<OfficeExtraction> {
    try {
        const result = await mammoth.extractRawText({ buffer });
        const text = cleanText(result.value ?? "");
        if (!text) throw parseFailure("Word document");
        assertTextSize(text, "Word document");
        return { text };
    } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw parseFailure("Word document", error);
    }
}

export async function extractPptxSlides(buffer: Buffer): Promise<OfficeExtraction> {
    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(buffer);
    } catch (error) {
        throw parseFailure("PowerPoint presentation", error);
    }

    const slideFiles = Object.keys(zip.files)
        .filter((name) => /^ppt\/slides\/slide(\d+)\.xml$/.test(name))
        .sort((a, b) => {
            const left = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
            const right = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
            return left - right;
        });

    if (slideFiles.length === 0) throw parseFailure("PowerPoint presentation");
    if (slideFiles.length > MAX_SLIDES) {
        throw new ValidationError(
            `PowerPoint presentation has too many slides. The maximum is ${MAX_SLIDES}.`,
            { provider: "GOOGLE_DRIVE", limitSlides: MAX_SLIDES },
        );
    }

    const sections: string[] = [];
    for (const [index, name] of slideFiles.entries()) {
        const file = zip.file(name);
        if (!file) continue;
        try {
            const xml = await file.async("text");
            const parsed = xmlParser.parse(xml) as Record<string, unknown>;
            const tokens: string[] = [];
            collectTextNodes(parsed, tokens);
            const slideText = cleanText(tokens.join(" "));
            if (slideText) sections.push(`Slide ${index + 1}: ${slideText}`);
        } catch (error) {
            throw parseFailure("PowerPoint presentation", error);
        }
    }

    const text = sections.join("\n\n");
    if (!text) throw parseFailure("PowerPoint presentation");
    assertTextSize(text, "PowerPoint presentation");
    return { text, slideCount: slideFiles.length };
}

function sharedStringValues(parsed: Record<string, unknown>): string[] {
    const sst = parsed.sst as Record<string, unknown> | undefined;
    const values: string[] = [];
    for (const item of asArray(sst?.si as unknown[] | undefined)) {
        const tokens: string[] = [];
        collectTextNodes(item, tokens);
        values.push(cleanText(tokens.join("")));
    }
    return values;
}

function cellValue(
    cell: Record<string, unknown>,
    sharedStrings: string[],
): string {
    const type = cell["@t"];
    const raw = cell.v;
    if (type === "s" && typeof raw !== "undefined") {
        return sharedStrings[Number(raw)] ?? "";
    }
    if (type === "b") {
        return String(raw) === "1" ? "true" : "false";
    }
    if (type === "inlineStr") {
        const tokens: string[] = [];
        collectTextNodes(cell.is, tokens);
        return cleanText(tokens.join(""));
    }
    if (typeof raw === "string" || typeof raw === "number") return String(raw);
    return "";
}

function workbookSheetNames(
    parsed: Record<string, unknown>,
    fallbackCount: number,
): string[] {
    const workbook = parsed.workbook as Record<string, unknown> | undefined;
    const sheets = workbook?.sheets as Record<string, unknown> | undefined;
    const names = asArray(sheets?.sheet as unknown[] | undefined)
        .map((sheet) => {
            const record = sheet as Record<string, unknown>;
            return typeof record["@name"] === "string" ? record["@name"] : "";
        })
        .filter(Boolean);
    while (names.length < fallbackCount) names.push(`Sheet ${names.length + 1}`);
    return names.slice(0, fallbackCount);
}

export async function extractXlsxSheets(buffer: Buffer): Promise<OfficeExtraction> {
    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(buffer);
    } catch (error) {
        throw parseFailure("Excel workbook", error);
    }

    const sheetFiles = Object.keys(zip.files)
        .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
        .sort((a, b) => {
            const left = Number(a.match(/sheet(\d+)\.xml$/)?.[1] ?? 0);
            const right = Number(b.match(/sheet(\d+)\.xml$/)?.[1] ?? 0);
            return left - right;
        });

    if (sheetFiles.length === 0) throw parseFailure("Excel workbook");
    if (sheetFiles.length > MAX_SHEETS) {
        throw new ValidationError(
            `Excel workbook has too many sheets. The maximum is ${MAX_SHEETS}.`,
            { provider: "GOOGLE_DRIVE", limitSheets: MAX_SHEETS },
        );
    }

    let names: string[] = [];
    const workbookFile = zip.file("xl/workbook.xml");
    if (workbookFile) {
        try {
            names = workbookSheetNames(
                xmlParser.parse(await workbookFile.async("text")) as Record<
                    string,
                    unknown
                >,
                sheetFiles.length,
            );
        } catch {
            names = [];
        }
    }

    let sharedStrings: string[] = [];
    const sharedFile = zip.file("xl/sharedStrings.xml");
    if (sharedFile) {
        try {
            sharedStrings = sharedStringValues(
                xmlParser.parse(await sharedFile.async("text")) as Record<
                    string,
                    unknown
                >,
            );
        } catch {
            sharedStrings = [];
        }
    }

    const sections: string[] = [];
    let cellCount = 0;
    for (const [sheetIndex, name] of sheetFiles.entries()) {
        const file = zip.file(name);
        if (!file) continue;
        try {
            const parsed = xmlParser.parse(await file.async("text")) as Record<
                string,
                unknown
            >;
            const worksheet = parsed.worksheet as Record<string, unknown> | undefined;
            const sheetData = worksheet?.sheetData as Record<string, unknown> | undefined;
            const lines: string[] = [];
            for (const row of asArray(sheetData?.row as unknown[] | undefined)) {
                const rowRecord = row as Record<string, unknown>;
                const cells: string[] = [];
                for (const cell of asArray(rowRecord.c as unknown[] | undefined)) {
                    cellCount += 1;
                    if (cellCount > MAX_CELLS) {
                        throw new ValidationError(
                            `Excel workbook has too many cells. The maximum is ${MAX_CELLS}.`,
                            { provider: "GOOGLE_DRIVE", limitCells: MAX_CELLS },
                        );
                    }
                    const cellRecord = cell as Record<string, unknown>;
                    const value = cellValue(cellRecord, sharedStrings).replace(
                        /\s+/g,
                        " ",
                    ).trim();
                    if (value) {
                        const reference =
                            typeof cellRecord["@r"] === "string"
                                ? `${cellRecord["@r"]}: `
                                : "";
                        cells.push(`${reference}${value}`);
                    }
                }
                if (cells.length > 0) lines.push(cells.join(" | "));
            }
            if (lines.length > 0) {
                sections.push(
                    `Sheet ${sheetIndex + 1}: ${names[sheetIndex] ?? `Sheet ${sheetIndex + 1}`}\n${lines.join("\n")}`,
                );
            }
        } catch (error) {
            if (error instanceof ValidationError) throw error;
            throw parseFailure("Excel workbook", error);
        }
    }

    const text = sections.join("\n\n");
    if (!text) throw parseFailure("Excel workbook");
    assertTextSize(text, "Excel workbook");
    return { text, sheetNames: names.slice(0, sheetFiles.length) };
}

function parseCsvRows(input: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let quoted = false;

    const pushField = () => {
        row.push(field);
        field = "";
    };
    const pushRow = () => {
        pushField();
        rows.push(row);
        row = [];
        if (rows.length > MAX_CSV_ROWS) {
            throw new ValidationError(
                `CSV has too many rows. The maximum is ${MAX_CSV_ROWS}.`,
                { provider: "GOOGLE_DRIVE", limitRows: MAX_CSV_ROWS },
            );
        }
    };

    for (let i = 0; i < input.length; i += 1) {
        const char = input[i]!;
        if (quoted) {
            if (char === '"') {
                if (input[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else {
                    quoted = false;
                }
            } else {
                field += char;
            }
            continue;
        }
        if (char === '"') {
            quoted = true;
        } else if (char === "," || char === "\t") {
            pushField();
        } else if (char === "\n") {
            pushRow();
        } else if (char !== "\r") {
            field += char;
        }
    }
    if (field.length > 0 || row.length > 0) pushRow();
    return rows;
}

export function extractStructuredText(
    buffer: Buffer,
    kind: "plain_text" | "markdown" | "csv",
): OfficeExtraction {
    const decoded = cleanText(new TextDecoder("utf-8").decode(buffer));
    if (!decoded) {
        throw new ValidationError("No readable text found in the selected file.");
    }
    if (kind === "csv") {
        const rows = parseCsvRows(decoded);
        const text = rows
            .map((row, index) => `Row ${index + 1}: ${row.join(" | ")}`)
            .join("\n");
        assertTextSize(text, "CSV");
        return { text, rowCount: rows.length };
    }
    assertTextSize(decoded, kind === "markdown" ? "Markdown file" : "Text file");
    return { text: decoded };
}
