// The virtual modules of the @reasonr/vite plugin.
declare module "virtual:reasonr/primitives" {
  /** The platform's own primitive implementations: primitive name → component. */
  const primitives: import("@reasonr/runtime").Registry;
  export default primitives;
}

declare module "virtual:reasonr/ui-program" {
  /** The model's interface program (reasonr build --dump-ui) or null. */
  const program: import("./Primitives").UIProgram | null;
  export default program;
}

declare module "virtual:reasonr/catalogs" {
  /** The apps with a catalog of their own: app → the loader of its catalog. */
  const catalogs: Record<
    string,
    () => Promise<{
      default: {
        primitives: import("@reasonr/runtime").Registry;
        Shell?: import("react").ComponentType<import("@reasonr/runtime").ShellProps>;
        SignIn?: import("react").ComponentType<import("@reasonr/runtime").SignInProps>;
      };
    }>
  >;
  export default catalogs;
}
