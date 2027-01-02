// The options several commands share, as their help describes them.
export const JSON_OPTION = `  --json              Write an error as one JSON object to standard error.`;

export const JSON_WARNINGS_OPTION = `  --json              Write an error, or the warnings, as one JSON object to standard
                      error.`;

export const CONFIG_OPTION = `  --config <file>     The configuration file with the operator's settings. Default: the
                      file PAGESTONE_CONFIG names, if any. A variable such as
                      PAGESTONE_LIMITS_BUDGET_PAGES wins over the file.`;

export const AUTO_INSTALL_OPTION = `  --auto-install      Install a missing print browser without asking, as the setting
                      browser.autoInstall does.`;

export const TEMPLATE_OPTION = `  --template <name or folder>
                      Print with this template in place of the request's: the folder
                      of one, by its path or its name here, or one "templates" lists.
                      A template's folder here wins over a name of the list, but
                      not over a built-in template's.`;

export const DATA_OPTIONS = `  --report <name>     A report of the folder reports.dir names, in place of a request:
                      give its values and data with the options below.
  --data <name>=<file>
                      The content of the data set <name> that the request names
                      without content. Once per data set.
  --root <folder>     The folder every --data file must lie in. Default: the request
                      file's folder; for standard input or --report, the current
                      folder.
  --value <name>=<text>
                      A named value the report declares: a text, a number such as
                      99.95 or a date such as 2026-12-31. Once per value.
  --values <file>     A JSON file with named values: one object, each value under its
                      name. A --value wins over it, and both win over the request's.
  --fail-on <level>   warning: fail on any warning, with no PDF. critical: print with
                      warnings. Only stricter than the operator's render.failOn.`;
