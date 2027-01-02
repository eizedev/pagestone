// The templates, for the other parts of Pagestone: src/engine/index.ts hands all of it on.
// templates: the report's HTML document from an operator's template, rendered in a worker
export { renderDocument, type DocumentInput, type DocumentOptions } from "./document.ts";
export {
  createCatalogue,
  TEMPLATE_FIELDS,
  templateNameProblem,
  type Catalogue,
  type Template,
  type TemplateField,
} from "./catalogue.ts";
export { builtinTemplates, DEFAULT_TEMPLATE, ownTemplates } from "./builtin.ts";
export {
  NEW_TEMPLATE,
  PREVIEW_REPORT,
  TEMPLATE_EXAMPLES,
  templateFile,
  type TemplateExample,
} from "./examples.ts";
// the operator's own templates, from the folder templates.dir names
export { designFindings } from "./findings.ts";
export {
  readTemplateFolder,
  TEMPLATE_FOLDER_LIMITS,
  withTemplateFolder,
  type OfferedTemplates,
} from "./folder.ts";
export { isTemplateFile } from "./folder-files.ts";
export {
  listTemplates,
  TEMPLATE_LIST_SCHEMA,
  TEMPLATE_LIST_SCOPES,
  type ListedTemplate,
} from "./list.ts";
export type { TemplatePage } from "./page-room.ts";
export {
  TEMPLATE_LIMITS,
  TemplateError,
  type TemplateErrorCode,
  type TemplateLimits,
  type TemplatePosition,
} from "./limits.ts";
