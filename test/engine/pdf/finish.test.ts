// The check and the metadata of every finished PDF, on PDFs built for the test: each hostile one
// holds one thing a report never needs, and the check must refuse it wherever it stands, packed
// into an object stream, behind a reference or with an escaped name included.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { finished } from "../../../src/engine/pdf/finished-engine.ts";
import { allText, basics, buildPdf, utf16 } from "./fixtures.ts";

const DATE = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const METADATA = { title: "Quarterly report", producer: "Pagestone", date: DATE };

const failsWith = (code: string) => (error: unknown) =>
  error instanceof PdfEngineError && error.code === code;

/** A link annotation on the page, with `entries` such as its action. */
const linkWith = (entries: string) =>
  basics("", "/Annots [4 0 R]").concat(
    `<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] ${entries} >>`,
  );

const HOSTILE: Record<string, string[]> = {
  "an open action that runs JavaScript": basics(
    "/OpenAction << /S /JavaScript /JS (app.alert(1)) >>",
  ),
  "an open action behind a reference": basics("/OpenAction 4 0 R").concat(
    "<< /S /GoTo /D [3 0 R /Fit] >>",
  ),
  "an automatic action of the catalogue": basics("/AA << /WC << /S /GoTo /D [3 0 R /Fit] >> >>"),
  "an automatic action of a page": basics("", "/AA << /O << /S /GoTo /D [3 0 R /Fit] >> >>"),
  "an automatic action of a link": linkWith(
    "/Dest [3 0 R /Fit] /AA << /E << /S /GoTo /D [3 0 R /Fit] >> >>",
  ),
  "a JavaScript name tree": basics("/Names << /JavaScript 4 0 R >>").concat(
    "<< /Names [(a) << /S /JavaScript /JS (1) >>] >>",
  ),
  "an attachment name tree": basics("/Names << /EmbeddedFiles 4 0 R >>").concat("<< /Names [] >>"),
  "any other name tree": basics("/Names << /AP 4 0 R >>").concat("<< /Names [] >>"),
  "a form": basics("/AcroForm << /Fields [] >>"),
  "an XFA form": basics("/AcroForm << /Fields [] /XFA 4 0 R >>").concat(
    "<< /Length 0 >>\nstream\n\nendstream",
  ),
  "an attachment of the catalogue": basics("/AF [4 0 R]").concat(
    "<< /Type /Filespec /F (a.txt) >>",
  ),
  "a portfolio": basics("/Collection << /Type /Collection >>"),
  "a base address for links": basics("/URI << /Base (https://example.com/) >>"),
  "a link that launches a program": linkWith("/A << /S /Launch /F (calc.exe) >>"),
  "a link into another PDF": linkWith("/A << /S /GoToR /F (other.pdf) /D [0 /Fit] >>"),
  "a link that submits a form": linkWith(
    "/A << /S /SubmitForm /F << /FS /URL /F (https://example.com/) >> >>",
  ),
  "a link that imports data": linkWith("/A << /S /ImportData /F (data.fdf) >>"),
  "a link that runs JavaScript": linkWith("/A << /S /JavaScript /JS (app.alert(1)) >>"),
  "a link to javascript:": linkWith("/A << /S /URI /URI (javascript:alert\\(1\\)) >>"),
  "a link to a file": linkWith("/A << /S /URI /URI (file:///etc/passwd) >>"),
  "a link over http": linkWith("/A << /S /URI /URI (http://example.com/) >>"),
  "a link with a space before https": linkWith("/A << /S /URI /URI ( https://example.com/) >>"),
  "a link to javascript: in a hex string": linkWith(
    `/A << /S /URI /URI <${Buffer.from("javascript:1").toString("hex")}> >>`,
  ),
  "a relative link": linkWith("/A << /S /URI /URI (/path) >>"),
  "a link whose next action runs JavaScript": linkWith(
    "/A << /S /GoTo /D [3 0 R /Fit] /Next [<< /S /GoTo /D [3 0 R /Fit] /Next << /S /JavaScript /JS (1) >> >>] >>",
  ),
  "an action with an owner, as attributes have": linkWith(
    "/A << /O /Layout /S /JavaScript /JS (1) >>",
  ),
  "an action without a type": linkWith("/A << /URI (https://example.com/) >>"),
  "an outline item that runs JavaScript": basics("/Outlines 4 0 R").concat(
    "<< /Type /Outlines /First 5 0 R /Last 5 0 R /Count 1 >>",
    "<< /Title (a) /Parent 4 0 R /A << /S /JavaScript /JS (1) >> >>",
  ),
  "an attachment annotation": basics("", "/Annots [4 0 R]").concat(
    "<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 1 1] /FS 5 0 R >>",
    "<< /Type /Filespec /EF << /F 6 0 R >> >>",
    "<< /Type /EmbeddedFile /Length 0 >>\nstream\n\nendstream",
  ),
  "a form field annotation": basics("", "/Annots [4 0 R]").concat(
    "<< /Type /Annot /Subtype /Widget /Rect [0 0 1 1] >>",
  ),
  "an annotation without a type in the page's list": basics("", "/Annots [4 0 R]").concat(
    "<< /Rect [0 0 1 1] >>",
  ),
  "an annotation outside a page": basics().concat(
    "<< /Type /Annot /Subtype /Screen /Rect [0 0 1 1] >>",
  ),
  "JavaScript that nothing refers to": basics().concat("<< /S /JavaScript /JS (app.alert(1)) >>"),
  "an attachment that nothing refers to": basics().concat(
    "<< /Type /EmbeddedFile /Length 0 >>\nstream\n\nendstream",
  ),
  "an action type escaped in upper case": linkWith("/A << /S /#4Caunch /F (calc.exe) >>"),
  "a link's action for its parent page": linkWith(
    "/Dest [3 0 R /Fit] /PA << /S /Launch /F (calc.exe) >>",
  ),
  "an action dressed as the attributes of a structure element": linkWith(
    "/A << /O /Layout /URI (javascript:1) >>",
  ),
  "a name escaped in lower case": basics("/#4fpenAction << /S /GoTo /D [3 0 R /Fit] >>"),
  "an action type behind a reference": linkWith("/A << /S 5 0 R /JS (1) >>").concat("/JavaScript"),
};

suite("the check refuses", () => {
  for (const [name, objects] of Object.entries(HOSTILE)) {
    test(name, async () => {
      await assert.rejects(finishPdf(buildPdf(objects), METADATA), failsWith("refused"));
    });
  }

  test("JavaScript packed into an object stream, which the raw bytes do not show", async () => {
    const objects = basics("/Names 4 0 R").concat("<< /JavaScript 5 0 R >>", "<< /Names [] >>");
    const pdf = buildPdf(objects, { packed: [1, 4] });
    assert.ok(!Buffer.from(pdf).toString("latin1").includes("JavaScript"));
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("refused"));
  });

  test("a second object of the same number in a later generation", async () => {
    const pdf = Buffer.concat([
      buildPdf(linkWith("/A 5 0 R").concat("<< /S /URI /URI (https://example.com/) >>")),
      Buffer.from("5 1 obj\n<< /S /Launch /F (calc.exe) >>\nendobj\n", "latin1"),
    ]);
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("unreadable"));
  });

  test("references that name no object, which a viewer might follow elsewhere", async () => {
    const cases = [
      linkWith("/A << /S /GoTo /D [3 0 R /Fit] /Next 5 1 R >>").concat("<< /S /Launch /F (x) >>"),
      basics("", "/Annots 4 1 R").concat("[5 0 R]", "<< /Subtype /RichMedia /Rect [0 0 1 1] >>"),
      basics("", "/Annots 9 0 R"),
      linkWith("/A 5 1 R").concat("<< /S /Launch /F (x) >>"),
    ];
    for (const objects of cases) {
      await assert.rejects(finishPdf(buildPdf(objects), METADATA), failsWith("unreadable"));
    }
  });

  test("an older revision's object that a later one no longer uses", async () => {
    const pdf = Buffer.concat([
      buildPdf(basics()),
      Buffer.from("4 0 obj\n<< /S /JavaScript /JS (1) >>\nendobj\n", "latin1"),
    ]);
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("refused"));
  });
});

suite("the check lets a report through", () => {
  test("links to https, mailto and places in the document", async () => {
    const objects = basics("/Dests 7 0 R", "/Annots [4 0 R 5 0 R 6 0 R 8 0 R]").concat(
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /Type /Action /S /URI /URI (https://example.com/a?b=c#d) >> >>",
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /S /URI /URI (MAILTO:someone@example.com) >> >>",
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /Dest /top >>",
      "<< /top [3 0 R /XYZ 0 200 0] >>",
      "<< /Subtype /Link /Rect [0 0 1 1] /A << /S /GoTo /D /top /Next << /S /URI /URI (https://example.com/) >> >> >>",
    );
    const pdf = await finishPdf(buildPdf(objects), METADATA);
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    assert.equal(document.getPage(0).node.Annots()?.size(), 4);
  });

  test("the attributes of structure elements in a tagged PDF, which are no actions", async () => {
    const objects = basics("/StructTreeRoot 4 0 R").concat(
      "<< /Type /StructTreeRoot /K [5 0 R 6 0 R] >>",
      "<< /Type /StructElem /S /TH /P 4 0 R /A << /O /Table /Scope /Column >> >>",
      "<< /S /L /P 4 0 R /A [<< /O /List /ListNumbering /Decimal >> 0 7 0 R] >>",
      "<< /O /Layout /Placement /Block >>",
    );
    await finishPdf(buildPdf(objects), METADATA);
  });

  test("an outline whose items follow each other, an escaped action type and a long array", async () => {
    const objects = basics("/Outlines 4 0 R", "/Annots [7 0 R]").concat(
      "<< /Type /Outlines /First 5 0 R /Last 6 0 R /Count 2 >>",
      "<< /Title (One) /Parent 4 0 R /Next 6 0 R /Dest [3 0 R /Fit] >>",
      "<< /Title (Two) /Parent 4 0 R /Prev 5 0 R /Dest [3 0 R /Fit] >>",
      "<< /Subtype /Link /Rect [0 0 1 1] /A << /S /#55RI /URI (https://example.com/) >> >>",
      `[${"0 ".repeat(600_000)}]`,
    );
    await finishPdf(buildPdf(objects), METADATA);
  });

  test("objects from an object stream, written out unpacked", async () => {
    const objects = basics("/Dests 4 0 R").concat("<< /top [3 0 R /Fit] >>");
    const pdf = await finishPdf(buildPdf(objects, { packed: [2, 3, 4] }), METADATA);
    const text = Buffer.from(pdf).toString("latin1");
    assert.ok(!/\/ObjStm|\/XRef/.test(text));
    assert.match(text, /\/top \[\s*3 0 R \/Fit\s*\]/);
  });
});

suite("a PDF the check cannot read", () => {
  const pdf = buildPdf(basics());
  const cases: Record<string, Uint8Array> = {
    empty: new Uint8Array(),
    "not a PDF": Buffer.from("hello, world"),
    "cut off": pdf.subarray(0, pdf.length / 2),
    "without a catalogue": buildPdf([]),
    "with a page tree for a catalogue": buildPdf(["<< /Type /Pages /Kids [] /Count 0 >>"]),
    "with an object that cannot be read": buildPdf(basics().concat("<< /A ) >>")),
    encrypted: buildPdf(
      basics().concat("<< /Filter /Standard /V 1 /R 2 /O <00> /U <00> /P -1 >>"),
      {
        trailer: "/Encrypt 4 0 R /ID [<00> <00>]",
      },
    ),
    "encrypted with a missing dictionary": buildPdf(basics(), { trailer: "/Encrypt 9 0 R" }),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    test(name, async () => {
      await assert.rejects(finishPdf(bytes, METADATA), failsWith("unreadable"));
    });
  }

  test("over the size limit", async () => {
    await assert.rejects(finishPdf(pdf, METADATA, pdf.length - 1), failsWith("unreadable"));
    await finishPdf(pdf, METADATA, pdf.length);
  });
});

/** The information dictionary of a PDF, as text. */
async function info(pdf: Uint8Array): Promise<Record<string, string>> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  const dict = document.context.lookup(document.context.trailerInfo.Info);
  assert.ok(dict && "entries" in dict);
  return Object.fromEntries(
    (dict as unknown as { entries(): [PDFName, unknown][] })
      .entries()
      .map(([key, value]) => [
        key.decodeText(),
        value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "",
      ]),
  );
}

suite("the metadata", () => {
  const MARKER = "marker-user-on-marker-host";
  const xmp = `<x:xmpmeta><rdf:Description pdf:Producer="${MARKER}"/></x:xmpmeta>`;
  const xmpStream = `<< /Type /Metadata /Subtype /XML /Length ${String(xmp.length)} >>\nstream\n${xmp}\nendstream`;

  test("holds the title, the producer and the job's date, and nothing Chromium wrote", async () => {
    const objects = basics("/Metadata 5 0 R", "/Metadata 6 0 R").concat(
      `<< /Title (Old) /Creator (${MARKER}) /Producer (Skia/PDF) /Author (${MARKER}) /CreationDate (D:20200101000000+05'00') >>`,
      xmpStream,
      xmpStream,
    );
    const trailer = "/Info 4 0 R /ID [<0123> <0123>]";
    const pdf = await finishPdf(buildPdf(objects, { trailer }), METADATA);
    assert.deepEqual(await info(pdf), {
      Title: "Quarterly report",
      Producer: "Pagestone",
      CreationDate: "D:20260102030405Z",
      ModDate: "D:20260102030405Z",
    });
    const text = await allText(pdf);
    for (const gone of [MARKER, utf16(MARKER), "Skia", "/Metadata", "xmpmeta", "Old", "/ID"]) {
      assert.ok(!text.includes(gone), gone);
    }
  });

  test("removes metadata that came packed in an object stream", async () => {
    const objects = basics("/Metadata 5 0 R").concat(`<< /Creator (${MARKER}) >>`, xmpStream);
    const pdf = buildPdf(objects, { packed: [1, 4], trailer: "/Info 4 0 R" });
    const text = await allText(await finishPdf(pdf, METADATA));
    assert.ok(!text.includes(MARKER));
  });

  test("keeps the document's own title when the job names none", async () => {
    const objects = basics().concat(
      `<< /Title <${Buffer.from("﻿Ä report", "utf16le").swap16().toString("hex")}> >>`,
    );
    const pdf = buildPdf(objects, { trailer: "/Info 4 0 R" });
    const metadata = { title: undefined, producer: "Acme Reports", date: DATE };
    const { Title, Producer } = await info(await finishPdf(pdf, metadata));
    assert.deepEqual({ Title, Producer }, { Title: "Ä report", Producer: "Acme Reports" });
  });

  test("has no title when neither the job nor the document names one", async () => {
    const pdf = await finishPdf(buildPdf(basics()), { ...METADATA, title: undefined });
    assert.equal((await info(pdf)).Title, undefined);
  });
});

suite("every engine's PDF passes the check", () => {
  /** An engine that returns the same PDF for every document, and counts its calls. */
  function fakeEngine(pdf: Uint8Array) {
    const calls: string[] = [];
    const engine: PdfEngine = {
      start: () => Promise.resolve(void calls.push("start")),
      print: () => Promise.resolve(pdf),
      close: () => Promise.resolve(void calls.push("close")),
    };
    return { engine, calls };
  }

  test("a hostile PDF from the engine fails the job", async () => {
    const { engine } = fakeEngine(buildPdf(HOSTILE["a form"] ?? []));
    await assert.rejects(finished(engine).print("<p>Report"), failsWith("refused"));
  });

  test("a harmless one gets its metadata, with the producer of the options", async () => {
    const { engine, calls } = fakeEngine(buildPdf(basics()));
    const wrapped = finished(engine, { producer: "Acme Reports" });
    await wrapped.start();
    const pdf = await wrapped.print("<p>Report", { title: "Report", date: DATE });
    await wrapped.close();
    assert.deepEqual(calls, ["start", "close"]);
    const { Title, Producer, CreationDate } = await info(pdf);
    assert.deepEqual(
      { Title, Producer, CreationDate },
      {
        Title: "Report",
        Producer: "Acme Reports",
        CreationDate: "D:20260102030405Z",
      },
    );
    assert.equal((await info(await finished(engine).print(""))).Producer, "Pagestone");
  });

  test("an empty producer and an invalid date are errors of the caller", async () => {
    const { engine } = fakeEngine(buildPdf(basics()));
    assert.throws(() => finished(engine, { producer: " " }), RangeError);
    await assert.rejects(finished(engine).print("", { date: new Date(Number.NaN) }), RangeError);
  });
});
