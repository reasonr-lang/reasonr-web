// The brand of the tenant's app (compiler plan 0053, U3): the manifest's
// theme, which a platform's catalog maps to its own tokens.
import { createContext, useContext } from "react";
import type { Theme } from "./types";

export const BrandContext = createContext<Theme | undefined>(undefined);

/** useBrand is the app's theme; undefined — the catalog's own look. */
export function useBrand(): Theme | undefined {
  return useContext(BrandContext);
}
