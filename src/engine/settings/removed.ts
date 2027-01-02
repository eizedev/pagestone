// The settings a release took away, each with what to do in its place. One that is still set is a
// problem like a wrong value, so nobody finds out from a PDF in other colours
// (docs/upgrading.md#the-look-of-every-report).
import { extname } from "node:path";

/** The settings that are gone, by key, with the variable each had and the file of a template it became. */
const REMOVED = Object.freeze({
  "design.file": {
    variable: "PAGESTONE_DESIGN_FILE",
    fileOf: () => "design.json",
  },
  "branding.logo": {
    variable: "PAGESTONE_BRANDING_LOGO",
    fileOf: (given: string) => {
      const kind = extname(given).toLowerCase();
      if (kind === ".jpeg") return "logo.jpg";
      return [".png", ".jpg"].includes(kind) ? `logo${kind}` : "logo.svg";
    },
  },
});

/** The groups of keys with no setting left: a file may still hold one. */
export const REMOVED_GROUPS: ReadonlySet<string> = new Set(["design"]);

/** What to do with the removed setting `name`, a key or a variable, that is set to `given`. */
export function removedSetting(name: string, given: unknown): string | undefined {
  const found = Object.entries(REMOVED).find(
    ([key, { variable }]) => key === name || variable === name,
  );
  if (found === undefined) return undefined;
  if (typeof given !== "string" || given === "none") {
    return "This setting is gone: the look comes from a template. Remove the setting.";
  }
  const file = found[1].fileOf(given);
  return (
    "This setting is gone: the look comes from a template. If you had a template company before this update, " +
    `use another name wherever this says company. Move the file to company/${file} in the ` +
    "folder of templates.dir, and set templates.dir to a folder of your choice if it is not set. Then set " +
    "templates.default to company, and remove this setting. The file needs no change. If templates.default " +
    "names another template already, name that one as extends in company/template.json."
  );
}
