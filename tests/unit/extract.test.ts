import { HEAD, makeDocx, makePdf } from "../fixtures/docs";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { detectReportFormat, extractReport, tableFromText, tablesFromHtml } from "@/lib/reports/extract";

describe("report extraction", () => {
  it("detects formats from file signatures, not just extensions", async () => {
    expect(detectReportFormat("x.pdf", await makePdf())).toBe("pdf");
    expect(detectReportFormat("renamed.xlsx", await makeDocx())).toBe("docx");
    expect(() => detectReportFormat("x.exe", Buffer.from("MZ"))).toThrow(/Unsupported/);
  });

  it("extracts the table from a DOCX and ignores surrounding paragraphs", async () => {
    const t = await extractReport("qc.docx", await makeDocx());
    expect(t.method).toBe("docx-table");
    expect(t.headers).toEqual(HEAD);
    expect(t.rows.map((r) => r.raw["Worker ID"])).toEqual(["HIN-78291", "BEN-82341", "HIN-10001"]);
    expect(t.rows[2].raw["QC Status"]).toBe("Partially Approved");
  });

  it("rebuilds table columns from PDF text positions", async () => {
    const t = await extractReport("qc.pdf", await makePdf());
    expect(t.method).toBe("pdf-text-positions");
    expect(t.headers).toEqual(HEAD);
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0].raw).toMatchObject({ "Worker ID": "HIN-78291", Language: "Hindi", "Accepted Hrs": "7.5", "QC Status": "Approved", Payable: "1500" });
    expect(t.rows[2].raw["QC Status"]).toBe("Partially Approved");
    expect(t.warnings.join(" ")).toMatch(/Ignored 1 line/); // the footer line
  });

  it("splits text tables on tabs, pipes and wide spaces", () => {
    expect(tableFromText("A\tB\n1\t2")).toEqual([["A", "B"], ["1", "2"]]);
    expect(tableFromText("| A | B |\n|---|---|\n| 1 | 2 |").map((r) => r.map((c) => c.trim()))).toEqual([["A", "B"], ["1", "2"]]);
    expect(tableFromText("Worker ID    Hours\nHIN-1        7")).toEqual([["Worker ID", "Hours"], ["HIN-1", "7"]]);
    expect(tablesFromHtml("<table><tr><td><p>a &amp; b</p></td><td>2</td></tr></table>")).toEqual([[["a & b", "2"]]]);
  });

  it("skips report titles above the table header in spreadsheets", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Weekly work report — Northwind"], [], ["Worker ID", "Hours"], ["HIN-1", 7]]), "R");
    const t = await extractReport("r.xlsx", XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
    expect(t.headers).toEqual(["Worker ID", "Hours"]);
    expect(t.rows).toEqual([{ rowNumber: 4, raw: { "Worker ID": "HIN-1", Hours: "7" } }]);
    expect(t.warnings.join(" ")).toMatch(/Skipped 2 line/);
  });
});
