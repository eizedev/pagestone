// What the interfaces use of the reports on the server.

// the operator's reports, from the folder reports.dir names, and what a list of them shows
export { REPORT_FOLDER_LIMITS } from "./folder.ts";
export { isReportName, REPORT_NAME_RULE, reportNamed, versionNamed } from "./name.ts";
export { problemsIn, reportFrom, errorsOf, type InvalidReport } from "./description.ts";
export { storedReport, type StoredReport } from "./stored.ts";
// the reports people upload: their store, and what each change makes of one
export { ReportConflict, ReportDamaged, UploadStore, type Found } from "./uploads/store.ts";
export { changed, created, restored, shown, trashed, untrashed } from "./uploads/changes.ts";
export {
  NewerFormatError,
  newContent,
  type NewContent,
  type ReportState,
  type StoredVersion,
} from "./uploads/state.ts";
export { StoreFull } from "./uploads/usage.ts";
export { sweep, type Swept } from "./uploads/sweep.ts";
export {
  listedError,
  listedReport,
  listReports,
  PRIVATE_REPORTS_SCHEMA,
  REPORT_LIST_SCHEMA,
  UPLOADS_LIST_SCHEMA,
  type ListedReport,
  type ListedUpload,
  type PrivateReport,
  type ReportList,
} from "./list.ts";
export {
  BROUGHT_BACK_SCHEMA,
  REPORT_SUMMARY_SCHEMA,
  REPORT_TRASH_SCHEMA,
  REPORT_VERSIONS_SCHEMA,
  type BroughtBack,
  type ListedVersion,
  type ReportSummary,
  type TrashedReport,
} from "./answers.ts";
