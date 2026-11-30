import assert from "node:assert/strict";
import { describe, it } from "node:test";
import JSZip from "jszip";
import {
    extractDocxText,
    extractPptxSlides,
    extractStructuredText,
    extractXlsxSheets,
} from "./office.js";

async function zip(files: Record<string, string>): Promise<Buffer> {
    const archive = new JSZip();
    for (const [name, content] of Object.entries(files)) {
        archive.file(name, content);
    }
    return archive.generateAsync({ type: "nodebuffer" });
}

describe("bounded Drive office extraction", () => {
    it("extracts Word paragraphs with mammoth", async () => {
        const buffer = await zip({
            "[Content_Types].xml":
                '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
            "_rels/.rels":
                '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
            "word/document.xml":
                '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello Word</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>',
        });

        const result = await extractDocxText(buffer);
        assert.match(result.text, /Hello Word/);
        assert.match(result.text, /Second paragraph/);
    });

    it("extracts PowerPoint slides in physical order", async () => {
        const slide = (text: string) =>
            `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
        const buffer = await zip({
            "ppt/slides/slide1.xml": slide("First slide"),
            "ppt/slides/slide2.xml": slide("Second slide"),
        });

        const result = await extractPptxSlides(buffer);
        assert.equal(result.slideCount, 2);
        assert.match(result.text, /Slide 1: First slide/);
        assert.match(result.text, /Slide 2: Second slide/);
    });

    it("extracts every Excel worksheet with names and cell references", async () => {
        const buffer = await zip({
            "xl/workbook.xml":
                '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Notes"/><sheet name="Totals"/></sheets></workbook>',
            "xl/sharedStrings.xml":
                '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Alpha</t></si><si><t>Beta</t></si></sst>',
            "xl/worksheets/sheet1.xml":
                '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>One</t></is></c></row></sheetData></worksheet>',
            "xl/worksheets/sheet2.xml":
                '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>10</v></c></row></sheetData></worksheet>',
        });

        const result = await extractXlsxSheets(buffer);
        assert.deepEqual(result.sheetNames, ["Notes", "Totals"]);
        assert.match(result.text, /Sheet 1: Notes/);
        assert.match(result.text, /A1: Alpha \| B1: One/);
        assert.match(result.text, /Sheet 2: Totals/);
        assert.match(result.text, /A1: 10/);
    });

    it("parses quoted CSV rows without losing commas", () => {
        const result = extractStructuredText(
            Buffer.from('name,note\n"Ada, Jr",hello\n'),
            "csv",
        );
        assert.equal(result.rowCount, 2);
        assert.match(result.text, /Row 2: Ada, Jr \| hello/);
    });
});
