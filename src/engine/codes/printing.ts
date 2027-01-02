// The codes of templates and of the print engine (entry.ts).
import { ENGINE_ANSWERS, entry, inArea } from "./entry.ts";

/** What an operator does about a template's limit. */
const TEMPLATE_LIMIT = "Print less, or ask the operator to check the template.";

/** What to do after the engine failed on its own. */
const AGAIN = "Render again later; if it stays, ask the operator to check the server's log.";

export const TEMPLATE_CODES = inArea(
  "templates",
  "concepts/templates.md#limits",
  {
    "template-unknown": entry(
      "critical",
      "The request names a template the operator does not offer, or sends one that extends such a template. Or the operator's default template does not exist, which every print needs.",
      "Name one of the operator's templates, such as report. The operator corrects `templates.default`.",
      { see: "concepts/templates.md#choosing-a-template" },
    ),
    "template-broken": entry(
      "critical",
      "The request, or the report on the server it names, uses a template of the operator's, named or by default, that has a problem or is over a limit of the folder. Or it shows the template's logo, whose file cannot be used. The message names the file and the problem. The command `reports` ends with this code where the folder holds a broken template and every report is right.",
      "Tell the operator, who corrects the file: a running server takes that over by itself. Other templates still print. The command `reports` names every problem.",
      { see: "reference/templates.md#a-broken-template" },
    ),
    "template-contract": entry(
      "critical",
      "The template requires a field the render does not have.",
      "Ask the operator to check the template's fields.",
      { see: "concepts/template-layout.md#what-a-layout-gets" },
    ),
    "template-syntax": entry(
      "critical",
      "The template is no valid Liquid, or names a filter that does not exist.",
      "Ask the operator to fix the template at the file and line the message names.",
      { see: "concepts/template-layout.md#writing-the-liquid" },
    ),
    "template-render": entry(
      "critical",
      "Rendering the template failed, for example on a variable or a partial that does not exist.",
      "Ask the operator to fix the template at the file and line the message names.",
      { see: "concepts/template-layout.md#writing-the-liquid" },
    ),
    "template-limit": entry(
      "critical",
      "The template's source, its render time or what it allocates is over a limit.",
      TEMPLATE_LIMIT,
    ),
    "template-memory": entry(
      "critical",
      "The template's worker ran out of its heap.",
      TEMPLATE_LIMIT,
    ),
    "template-timeout": entry(
      "critical",
      "The template's render took longer than its limit.",
      TEMPLATE_LIMIT,
    ),
    "template-output": entry(
      "critical",
      "The template's HTML grew past its limit.",
      TEMPLATE_LIMIT,
    ),
    // a crash, not the template's fault: a template past a limit ends with that limit's code
    "template-crash": entry("fault", "The template's worker ended without a result.", AGAIN),
  },
  ENGINE_ANSWERS,
);

export const PRINTING_CODES = inArea(
  "printing",
  "concepts/printing.md",
  {
    "browser-missing": entry(
      "fault",
      "The print browser this version needs is not installed: it is missing, or only an older build is there.",
      "Install it once with the command `install-browser`, let the setting `browser.autoInstall` install it, or use the container image, which brings it.",
      { see: "reference/cli.md#the-print-browser" },
    ),
    "browser-launch": entry(
      "fault",
      "The print browser is installed, but did not start.",
      "Check that the host has what the browser needs, such as its system libraries on Linux, and run `install-browser --check`.",
    ),
    "browser-sandbox": entry(
      "fault",
      "The print browser did not start: the host does not let it set up its sandbox, or the sandbox lacks a layer the setting `browser.sandbox` requires.",
      "Allow unprivileged user namespaces and seccomp on the host. On a host whose kernel cannot give them, set `browser.sandbox` to `setuid` and give the `setuid` helper the rights it needs: in a container, the capabilities `SYS_ADMIN` and `SYS_CHROOT` and no `no-new-privileges`.",
      { see: "getting-started/host.md" },
    ),
    "browser-unsafe": entry(
      "fault",
      "The print browser would run without its sandbox or with a background service on.",
      "Remove the switch that turns the sandbox off.",
      { see: "concepts/printing.md#the-sandbox" },
    ),
    "print-markup": entry(
      "critical",
      "The document holds markup the print page refuses: a declarative shadow root, a frame, an object, an embed or SVG animation.",
      "Leave out the markup, such as a declarative shadow root in a template.",
      { see: "concepts/printing.md#the-print-page" },
    ),
    "print-navigation": entry(
      "critical",
      "The document tried to leave the print page, for example with a meta refresh.",
      "Leave out what navigates, such as a meta refresh in a template.",
    ),
    "print-timeout": entry(
      "critical",
      "The document took longer than its limit to load in the print page.",
      "Print less, such as fewer or smaller images.",
    ),
    "print-crash": entry("fault", "The print page or the browser crashed during the job.", AGAIN),
    "pdf-refused": entry(
      "critical",
      "The finished PDF holds something the check refuses, such as JavaScript or an attachment.",
      "Ask the operator to check the template and the server's log.",
    ),
    "pdf-unreadable": entry(
      "critical",
      "The finished PDF cannot be read by the check: malformed, encrypted or over a limit of the check.",
      "Print less, or ask the operator to check the server's log.",
    ),
    "print-closed": entry(
      "fault",
      "The print engine was closed, such as while the server stops.",
      AGAIN,
    ),
  },
  ENGINE_ANSWERS,
);
