// The routes of what a render request may name: the reports on the server and the templates
// (docs/reference/rest-api.md).
import { listTemplates, TEMPLATE_LIST_SCOPES } from "../engine/index.ts";
import { json } from "./answer.ts";
import { reportCallerOf } from "./reports/routes.ts";
import type { Route } from "./routes.ts";

export const LIST_ROUTES: Readonly<Record<string, Route>> = {
  "/v1/reports": {
    scope: "render",
    methods: {
      GET: async (_message, response, routes, { said }) => {
        json(response, 200, await routes.reports.list(reportCallerOf(routes, said, response)));
      },
    },
  },
  "/v1/templates": {
    scope: TEMPLATE_LIST_SCOPES,
    methods: {
      GET: (_message, response, routes) => {
        json(response, 200, listTemplates(routes.folders.settings.templates));
      },
    },
  },
};
