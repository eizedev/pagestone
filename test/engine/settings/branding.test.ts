// The branding as settings: each keeps the variable it always had, `none` (and null in the file)
// switches off what can be off, a value the branding's rules refuse is a problem that names where
// it was set, and the settings give every interface the same branding.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  BRANDING_VARIABLES,
  DEFAULT_BRANDING,
  resolveBranding,
} from "../../../src/engine/index.ts";
import {
  resolveSettings,
  settingsFromEnvironment,
  settingsFromObject,
  settingsSkippingProblems,
} from "../../../src/engine/settings/check.ts";
import { linesOf, settingsOf } from "./helpers.ts";

suite("the branding's variables", () => {
  test("are the names they always had, made from the keys", () => {
    assert.deepEqual(BRANDING_VARIABLES, {
      name: "PAGESTONE_BRANDING_NAME",
      docsUrl: "PAGESTONE_BRANDING_DOCS_URL",
      schemaBaseUrl: "PAGESTONE_BRANDING_SCHEMA_BASE_URL",
      icon: "PAGESTONE_BRANDING_ICON",
      logo: "PAGESTONE_BRANDING_LOGO",
      support: "PAGESTONE_BRANDING_SUPPORT",
      pdfProducer: "PAGESTONE_BRANDING_PDF_PRODUCER",
      webhookUserAgent: "PAGESTONE_BRANDING_WEBHOOK_USER_AGENT",
    });
  });

  test("set each setting; empty is not set, none switches off what can be off", () => {
    const { branding } = settingsOf(
      settingsFromEnvironment({
        PAGESTONE_BRANDING_NAME: " Acme ",
        PAGESTONE_BRANDING_DOCS_URL: "none",
        PAGESTONE_BRANDING_SUPPORT: "",
        PAGESTONE_BRANDING_PDF_PRODUCER: "none",
        PAGESTONE_BRANDING_LOGO: " /srv/acme/logo.png ",
      }),
    );
    assert.equal(branding.name, "Acme");
    assert.equal(branding.docsUrl, null);
    // empty is not set: the support line takes its default, none under another name
    assert.equal(branding.support, null);
    assert.equal(branding.logo, "/srv/acme/logo.png");
    // `none` only switches off what can be off: a producer named none is a name
    assert.equal(branding.pdfProducer, "none");
    assert.equal(branding.webhookUserAgent, "Acme");
    const off = settingsOf(settingsFromEnvironment({ PAGESTONE_BRANDING_LOGO: "none" }));
    assert.equal(off.branding.logo, null);
  });

  test("give the defaults when none is set", () => {
    assert.deepEqual(settingsOf(settingsFromEnvironment({})).branding, DEFAULT_BRANDING);
  });

  test("a variable under the branding's prefix that names no setting is a problem", () => {
    const layer = settingsFromEnvironment({ PAGESTONE_BRANDING_DOCS_URI: "none" });
    assert.deepEqual(linesOf(layer), [
      "PAGESTONE_BRANDING_DOCS_URI: There is no such setting. Did you mean PAGESTONE_BRANDING_DOCS_URL?",
    ]);
  });
});

suite("the branding in the configuration file", () => {
  test("sets each setting; null and none switch off what can be off", () => {
    const branding = {
      name: "Acme Reports",
      docsUrl: null,
      support: "none",
      schemaBaseUrl: "https://reports.example/v1/schemas/",
    };
    const settings = settingsOf(settingsFromObject({ branding }, "config.json"));
    assert.deepEqual(
      settings.branding,
      resolveBranding({ ...branding, docsUrl: null, support: null }),
    );
    assert.equal(settings.branding.pdfProducer, "Acme Reports");
  });

  test("a variable wins over the file", () => {
    const file = settingsFromObject({ branding: { name: "From the file" } }, "config.json");
    const env = settingsFromEnvironment({ PAGESTONE_BRANDING_NAME: "From the variable" });
    assert.equal(settingsOf(file, env).branding.name, "From the variable");
  });
});

suite("a branding value its rules refuse", () => {
  test("is a problem at the variable or the file's key, with the rule", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_BRANDING_DOCS_URL: "docs.example",
      PAGESTONE_BRANDING_NAME: "x".repeat(65),
      PAGESTONE_BRANDING_WEBHOOK_USER_AGENT: "Bérichte",
    });
    const file = settingsFromObject(
      { branding: { support: "a\nb", name: null, logo: 3, icon: " " } },
      "config.json",
    );
    assert.deepEqual(linesOf(env), [
      "PAGESTONE_BRANDING_DOCS_URL: The branding setting docsUrl must be an absolute http or https address that ends with /, without a query, fragment or user.",
      "PAGESTONE_BRANDING_NAME: The branding setting name has more than 64 characters.",
      "PAGESTONE_BRANDING_WEBHOOK_USER_AGENT: The branding setting webhookUserAgent must be visible ASCII, as a header value is.",
    ]);
    assert.deepEqual(linesOf(file), [
      "config.json, branding.support: The branding setting support holds a control or formatting character.",
      "config.json, branding.name: The value is not text.",
      "config.json, branding.logo: The value is not text or null.",
      "config.json, branding.icon: The branding setting icon is empty.",
    ]);
  });

  test("never quotes the value, which may hold a password", () => {
    const layer = settingsFromEnvironment({
      PAGESTONE_BRANDING_SCHEMA_BASE_URL: "https://user:secret@docs.example/",
    });
    assert.equal(layer.problems.length, 1);
    assert.doesNotMatch(linesOf(layer).join("\n"), /secret/);
  });

  test("stops the settings, and is left at its default only for what is shown before them", () => {
    const layers = [
      settingsFromEnvironment({
        PAGESTONE_BRANDING_NAME: "Acme Reports",
        PAGESTONE_BRANDING_DOCS_URL: "docs.example",
      }),
    ];
    assert.ok("problems" in resolveSettings(layers));
    const shown = settingsSkippingProblems(layers).branding;
    assert.equal(shown.name, "Acme Reports");
    // the default of the docs links under another name: none
    assert.equal(shown.docsUrl, null);
  });
});
