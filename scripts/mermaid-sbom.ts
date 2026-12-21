// The packages inside Mermaid's browser build as a CycloneDX SBOM. A minified file names none of them
// to a scanner; Syft and Grype read an SBOM they find in an image, so the image's SBOM and its
// vulnerability scan cover them. The build (scripts/build.ts) writes it beside the bundle, from the
// same list as the licences (scripts/mermaid-packages.ts).
import { bundledPackages } from "./mermaid-packages.ts";

/** Where the package carries it. Syft knows the format by the ending `.cdx.json`. */
export const MERMAID_SBOM = "dist/vendor/mermaid/bundled.cdx.json";

/** The text of MERMAID_SBOM for the Mermaid installed in `nodeModules`. */
export function mermaidSbom(nodeModules: string): string {
  const components = bundledPackages(nodeModules).map(({ name, version }) => ({
    type: "library",
    name,
    version,
    // the package URL of a scoped package writes its "@" as %40
    purl: `pkg:npm/${name.replace(/^@/, "%40")}@${version}`,
  }));
  const sbom = { bomFormat: "CycloneDX", specVersion: "1.6", version: 1, components };
  return `${JSON.stringify(sbom, null, 2)}\n`;
}
