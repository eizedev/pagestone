// The one escaping helper: every value a template is given is escaped, unless it is Html.
import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeHtml, markup, trustedHtml } from "../../src/engine/html/html.ts";

test("every character that means something in HTML is escaped, in text and in attributes", () => {
  const value = `<script>alert("x")</script> & 'y'`;
  assert.equal(
    markup`<td title="${value}">${value}</td>`.text,
    '<td title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;">' +
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;</td>",
  );
  assert.equal(escapeHtml("&amp;"), "&amp;amp;");
});

test("Html, a list of Html and numbers are placed as they are; nothing else is", () => {
  const cell = markup`<td>${"a<b"}</td>`;
  assert.equal(markup`<tr>${[cell, cell]}</tr>`.text, "<tr><td>a&lt;b</td><td>a&lt;b</td></tr>");
  assert.equal(markup`${12.5}`.text, "12.5");
  assert.equal(markup`${trustedHtml("<p>sanitised</p>")}`.text, "<p>sanitised</p>");
  // an object that only looks like Html, as parsed JSON could, is no Html
  const forged = JSON.parse('{"text":"<script>"}') as unknown as string;
  assert.equal(markup`${forged}`.text, "[object Object]");
});
