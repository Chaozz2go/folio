// The one place the version is kept is package.json; tauri.conf.json reads it from there,
// scripts/set-version.mjs carries it into Cargo.toml. Vite takes only this field into the build.
import { version } from "../package.json";

/** The version of this Folio, e.g. "1.1.0". */
export const APP_VERSION: string = version;
