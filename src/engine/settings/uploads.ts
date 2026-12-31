// The settings of the reports people upload (docs/concepts/uploaded-reports.md#the-settings).
import { choice, flag, setting } from "./define.ts";
import type { Setting } from "./kinds.ts";

/** The values of `reports.uploads`: `auto` takes uploads once there is a folder and sign-in for them. */
const UPLOADS = Object.freeze(["auto", "off"] as const);

/** The reports people upload (docs/concepts/uploaded-reports.md), kept in storage.dir. */
export interface UploadSettings {
  readonly uploads: (typeof UPLOADS)[number];
  /** Whether who may change reports may change those others share too. */
  readonly othersMayChange: boolean;
  /** The versions kept of each report. */
  readonly keepVersions: number;
  /** How many days a deleted report can be brought back. */
  readonly trashDays: number;
  /** The bytes of all of them together, old versions and the trash included. */
  readonly maxStoredBytes: number;
  /** The reports there may be, the trash included. */
  readonly maxStored: number;
}

/**
 * The uploads of a server that sets nothing. The limits are there for a script gone wrong, not as a
 * quota: 10,000 reports list in half a second, 30,000 in one to two (measured on an SSD).
 */
export const UPLOAD_DEFAULTS: UploadSettings = {
  uploads: "auto",
  othersMayChange: false,
  keepVersions: 20,
  trashDays: 30,
  maxStoredBytes: 1024 * 1024 * 1024,
  maxStored: 10_000,
};

/** Where these settings have their reasons. */
const DOCS = "concepts/uploaded-reports.md#the-settings";

/** The most versions of a report: each change writes the list of them again. */
const VERSIONS_BOUND = {
  max: 1000,
  reason: "every change writes the list of them",
  measured: false,
};

/** The most days a deleted report stays: ten years. */
const TRASH_BOUND = { max: 3650, reason: "ten years", measured: false };

export const UPLOAD_SETTINGS: readonly Setting[] = Object.freeze([
  choice("reports.uploads", UPLOADS, UPLOAD_DEFAULTS.uploads, DOCS),
  flag("reports.othersMayChange", UPLOAD_DEFAULTS.othersMayChange, DOCS),
  setting("reports.keepVersions", UPLOAD_DEFAULTS.keepVersions, 1, DOCS, VERSIONS_BOUND),
  setting("reports.trashDays", UPLOAD_DEFAULTS.trashDays, 0, DOCS, TRASH_BOUND),
  setting("reports.maxStoredBytes", UPLOAD_DEFAULTS.maxStoredBytes, 1, DOCS),
  setting("reports.maxStored", UPLOAD_DEFAULTS.maxStored, 1, DOCS),
]);
