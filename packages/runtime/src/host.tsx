// The web's host of the screens (compiler plan 0044): a label is data-rr
// (and an input's element id, for its form label), a box is a div, a link
// an anchor that navigates in place, the automatic UI plain HTML.
import type { ReactNode } from "react";
import { inputId, setHost, useLabel, type Attrs, type Host, type Item, type Node, type RR, type Value } from "@reasonr/core";

function label(rr: string, value?: Value): Attrs {
  const a: Attrs = { "data-rr": rr };
  if (value !== undefined) a["data-rr-value"] = JSON.stringify(value);
  return a;
}

function Box({ attrs, children }: { attrs?: Attrs; children?: ReactNode }) {
  return <div {...(attrs ?? {})}>{children}</div>;
}

function Link({ href, attrs, go, children }: { href: string; attrs: Attrs; go(): void; children?: ReactNode }) {
  return (
    <a href={href} {...attrs} onClick={(e) => { e.preventDefault(); go(); }}>
      {children}
    </a>
  );
}

// The automatic UI: a primitive without an implementation (RFC §22.1)
export function Auto(props: Record<string, any>) {
  const n = props.node as Node | undefined;
  const label = useLabel();
  const rr = props.rr as RR | undefined;
  if (n?.kind === "field" && n.input) {
    return (
      <label {...(rr?.root ?? {})}>
        {props.caption} <input value={props.value === undefined || props.value === null ? "" : String(props.value)} onChange={(e) => props.onChange?.(e.target.value)} />
      </label>
    );
  }
  if (n?.kind === "field") return <span {...(rr?.root ?? {})}>{label(n.fieldType, props.value)}</span>;
  if (props.submit) {
    return (
      <div {...(rr?.root ?? {})}>
        {(props.children as Item[] | undefined)?.map((it) => <div key={it.key}>{it.node}</div>)}
        <button {...(rr?.submit ?? {})} disabled={props.busy} onClick={() => void props.submit()}>{props.caption}</button>
      </div>
    );
  }
  if (props.href) return <a href={props.href} {...(rr?.root ?? {})} onClick={(e) => { e.preventDefault(); props.go(); }}>{props.caption}</a>;
  return (
    <div {...(rr?.root ?? {})}>
      {props.data !== undefined && <pre>{JSON.stringify(props.data, null, 2)}</pre>}
      {Object.entries(props)
        .filter(([, v]) => Array.isArray(v) && v.length > 0 && (v[0] as Item).node !== undefined)
        .map(([k, v]) => <div key={k}>{(v as Item[]).map((it) => <div key={it.key}>{it.node}</div>)}</div>)}
    </div>
  );
}

/** The web's host; the runtime sets it as the default on import. */
export const webHost: Host = {
  label,
  inputLabel: (rr) => ({ ...label(rr), id: inputId(rr) }),
  Box,
  Link,
  Auto,
  // A read-only input (compiler plan 0068): the browser disables the
  // controls inside.
  ReadOnly: ({ children }) => <fieldset disabled style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>{children}</fieldset>,
  // The browser downloads the file: a link to its content, clicked.
  save: async (file, name) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};

setHost(webHost);
