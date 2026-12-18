// The branding settings: their defaults, the producer and User-Agent that follow the name, the
// values that are refused, the environment variables and the docs links built on the base.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  BRANDING_VARIABLES,
  BrandingError,
  brandingFromEnvironment,
  DEFAULT_BRANDING,
  DEFAULT_SCHEMA_BASE,
  docsLink,
  resolveBranding,
  type BrandingSettings,
} from "../../src/engine/index.ts";

/** Settings resolveBranding refuses: empty, a control character, too long, or no base address. */
const REFUSED: BrandingSettings[] = [
  { name: " " },
  { name: "Acme\u001b[31m" },
  { name: "x".repeat(65) },
  { support: "a\nb" },
  { docsUrl: "docs/" },
  { docsUrl: "https://docs.example" },
  { docsUrl: "ftp://docs.example/" },
  { schemaBaseUrl: "javascript:alert(1)/" },
  { docsUrl: "https://docs.example/a?b/" },
  { docsUrl: "https://docs.example/#a/" },
  { docsUrl: "https://user:secret@docs.example/" },
  { webhookUserAgent: "Bérichte" },
  { icon: "" },
  { logo: " " },
  { logo: "logo\u0000.png" },
];

suite("resolveBranding", () => {
  test("without settings is Pagestone's name, docs, schemas and issue tracker", () => {
    assert.deepEqual(resolveBranding(), DEFAULT_BRANDING);
    assert.equal(DEFAULT_BRANDING.name, "Pagestone");
    assert.equal(DEFAULT_BRANDING.schemaBaseUrl, DEFAULT_SCHEMA_BASE);
    assert.match(DEFAULT_BRANDING.support ?? "", /github\.com\/eizedev\/pagestone\/issues/);
  });

  test("the producer and the User-Agent follow the name unless they are set", () => {
    const named = resolveBranding({ name: "Acme Reports" });
    assert.equal(named.pdfProducer, "Acme Reports");
    assert.equal(named.webhookUserAgent, "Acme Reports");
    const own = resolveBranding({
      name: "Acme",
      pdfProducer: "Acme PDF",
      webhookUserAgent: "acme/1",
    });
    assert.deepEqual([own.pdfProducer, own.webhookUserAgent], ["Acme PDF", "acme/1"]);
  });

  test("the User-Agent of a name outside ASCII drops the accents, and is never Pagestone", () => {
    assert.equal(resolveBranding({ name: "Bérichte Zürich" }).webhookUserAgent, "Berichte Zurich");
    assert.equal(resolveBranding({ name: "報告" }).webhookUserAgent, "report-engine");
    // a name that decomposes into more characters still gives a User-Agent within its limit
    assert.equal(resolveBranding({ name: "\u2487".repeat(64) }).webhookUserAgent.length, 200);
  });

  test("null switches the docs links, the icon, the logo and the support line off", () => {
    const off = resolveBranding({ docsUrl: null, icon: null, logo: null, support: null });
    assert.deepEqual([off.docsUrl, off.icon, off.logo, off.support], [null, null, null, null]);
    assert.equal(docsLink(off, "concepts/printing/"), undefined);
  });

  test("refuses an empty value, a control character, a long one and an address it cannot build on", () => {
    for (const settings of REFUSED) {
      assert.throws(() => resolveBranding(settings), BrandingError, JSON.stringify(settings));
    }
  });
});

suite("brandingFromEnvironment", () => {
  test("reads each PAGESTONE_BRANDING_ variable; empty is not set, none switches off", () => {
    const env = {
      [BRANDING_VARIABLES.name]: " Acme ",
      [BRANDING_VARIABLES.docsUrl]: "none",
      [BRANDING_VARIABLES.support]: "",
      [BRANDING_VARIABLES.pdfProducer]: "none",
      [BRANDING_VARIABLES.logo]: " /srv/acme/logo.png ",
    };
    const settings = brandingFromEnvironment(env);
    assert.equal(settings.logo, "/srv/acme/logo.png");
    assert.equal(brandingFromEnvironment({ [BRANDING_VARIABLES.logo]: "none" }).logo, null);
    assert.equal(settings.name, "Acme");
    assert.equal(settings.docsUrl, null);
    assert.equal(settings.support, undefined);
    // `none` only switches off what can be off: a producer named none is a name
    assert.equal(settings.pdfProducer, "none");
    assert.deepEqual(brandingFromEnvironment({}), noSettings());
  });
});

/** The settings of an environment without any branding variable: none set. */
const noSettings = () =>
  Object.fromEntries(Object.keys(BRANDING_VARIABLES).map((setting) => [setting, undefined]));

test("a docs link is built on the base, also one below a path", () => {
  const own = resolveBranding({ docsUrl: "https://intranet.example/manuals/reports/" });
  assert.equal(
    docsLink(own, "reference/cli/"),
    "https://intranet.example/manuals/reports/reference/cli/",
  );
  assert.equal(
    docsLink(DEFAULT_BRANDING, "reference/cli/"),
    `${DEFAULT_BRANDING.docsUrl ?? ""}reference/cli/`,
  );
});
