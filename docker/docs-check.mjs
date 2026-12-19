// The check of the docs the image serves under /docs/ (#38), run by the image's job in CI
// (.github/workflows/image-check.yml) inside a container without a network: it opens the home
// page, a reference page and the search in the image's own browser, and fails on any request to
// another origin and on any report of the pages' content security policy. A page that loads a
// script, a font or an image from elsewhere, such as a theme feature fetched from a CDN, fails
// here, not only offline at an operator's. It also checks that every link of llms.txt is relative,
// reads the Markdown file it links first, and follows every relative link of a nested page's
// Markdown file. It reads the server's address from its first argument, and finds playwright-core
// where the image installs it, or where PLAYWRIGHT_CORE says.
//
//   docker compose exec -T pagestone node --input-type=module - http://127.0.0.1:8080 < docker/docs-check.mjs
// Node.js and browser globals; this file stands outside the TypeScript project
/* global console, document, fetch, process, URL */
const playwright =
  process.env.PLAYWRIGHT_CORE ?? "/opt/pagestone/node_modules/playwright-core/index.mjs";
const { chromium } = await import(playwright);

// `node - <address>` gives the address after node and the dash
const base = new URL(process.argv[2] ?? "http://127.0.0.1:8080");
const failures = [];

/** The link targets of a Markdown text, with or without angle brackets. */
function markdownLinks(text) {
  return [...text.matchAll(/\]\(<?([^)>\s]+)>?\)/g)].map((match) => match[1]);
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  // the context's requests: the page's and its workers', such as the search's
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol !== "data:" && url.origin !== base.origin) {
      failures.push(`a request to another origin: ${url.origin}${url.pathname}`);
    }
  });
  const reports = (message) => {
    if (/Content Security Policy/i.test(message.text()))
      failures.push(`a policy report: ${message.text()}`);
  };
  page.on("console", reports);
  page.on("worker", (worker) => worker.on("console", reports));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`Content Security Policy: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });

  for (const path of ["/docs/", "/docs/reference/rest-api/"]) {
    const response = await page.goto(new URL(path, base).href, { waitUntil: "networkidle" });
    if (response?.status() !== 200) failures.push(`${path}: ${String(response?.status())}`);
    if ((await page.locator("h1").count()) === 0) failures.push(`${path}: no heading`);
    // built with a placeholder site_url and no canonical links (docker/Dockerfile), a page names no
    // address as its home
    const home = page.locator('link[rel="canonical"], meta[property^="og:"]');
    if ((await home.count()) > 0) failures.push(`${path}: a canonical link or link preview tags`);
  }

  // llms.txt for agents, with relative links to the pages' Markdown files (docker/Dockerfile)
  const llms = await fetch(new URL("/docs/llms.txt", base));
  const index = llms.ok ? await llms.text() : "";
  const links = markdownLinks(index);
  const absolute = links.filter((link) => /^[a-z]+:|^\//i.test(link));
  const first = links[0];
  if (first === undefined || absolute.length > 0) {
    failures.push(
      `/docs/llms.txt: ${String(llms.status)}, links not relative: ${absolute.join(" ")}`,
    );
  } else {
    const markdown = await fetch(new URL(first, llms.url));
    if (!markdown.ok || !markdown.headers.get("content-type")?.startsWith("text/markdown")) {
      failures.push(
        `/docs/${first}: ${String(markdown.status)} ${markdown.headers.get("content-type")}`,
      );
    }
  }

  // a page's Markdown file two folders deep: the build makes its links relative to its own folder,
  // so each must reach a file of the site
  const nested = new URL("/docs/reference/rest-api/index.md", base);
  const answer = await fetch(nested);
  const targets = markdownLinks(answer.ok ? await answer.text() : "")
    .filter((link) => !/^[a-z]+:|^\/|^#/i.test(link))
    .map((link) => new URL(link, nested).pathname);
  if (targets.length === 0) {
    failures.push(`${nested.pathname}: ${String(answer.status)}, no relative links`);
  }
  for (const path of new Set(targets)) {
    const target = await fetch(new URL(path, base));
    if (!target.ok) {
      failures.push(`${nested.pathname}: a link to ${path} answers ${String(target.status)}`);
    }
  }

  // the search runs in a worker of its own and reads the index from the server
  await page.keyboard.press("/");
  await page.keyboard.type("seccomp");
  // the theme's search draws in a shadow root with class names of its own: its count of results
  const found = page.getByText(/^[1-9]\d* results?$/);
  await found.waitFor({ timeout: 15_000 }).catch(() => failures.push("the search found nothing"));
  await page.waitForLoadState("networkidle");
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("The docs load from the server alone, and the search answers.");
