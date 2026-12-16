// The hostile PDFs of the check's tests, each holding one thing a report never needs, by what it
// is. finish.test.ts expects the check to refuse every one.
import { basics } from "./fixtures.ts";

/** A link annotation on the page, with `entries` such as its action. */
export const linkWith = (entries: string) =>
  basics("", "/Annots [4 0 R]").concat(
    `<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] ${entries} >>`,
  );

export const HOSTILE: Record<string, string[]> = {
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
  "a mail link with an attachment": linkWith(
    "/A << /S /URI /URI (mailto:a@example.com?subject=x&attach=/etc/passwd) >>",
  ),
  "a mail link with an escaped attachment field": linkWith(
    "/A << /S /URI /URI (mailto:a@example.com?%61ttach=x) >>",
  ),
  "a mail link with a broken field name": linkWith(
    "/A << /S /URI /URI (mailto:a@example.com?%zz=x) >>",
  ),
  "a requirement whose handler is a script": basics(
    "/Requirements [<< /Type /Requirement /S /EnableJavaScripts /RH [<< /Type /ReqHandler /S /JS /Script (app.alert(1)) >>] >>]",
  ),
  "a stream from an external file": basics().concat(
    "<< /Length 0 /F (/etc/passwd) >>\nstream\n\nendstream",
  ),
  "a mail link with a semicolon between fields": linkWith(
    "/A << /S /URI /URI (mailto:a@example.com?subject=x;attach=/etc/passwd) >>",
  ),
  "a mail link with an encoded question mark": linkWith(
    "/A << /S /URI /URI (mailto:a@example.com%3Fattach=/etc/passwd) >>",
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
