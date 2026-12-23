// The primitives of the pilot plans (0028, 0031, 0032): machine states,
// countdowns, numbers, charts, timelines and files.
import { AutoComplete, Button as AButton, Flex, Image, Input, Space, Statistic, Steps, Tag as ATag, Timeline as ATimeline, Typography } from "antd";
import { Fragment, useEffect, useRef, useState } from "react";
import { deviceToken, fileToken, pushSubscription, translate, useLabel, useLang, useScreen, useT, type FileValue, type Page, type RowItem } from "@reasonr/runtime";

type Any = Record<string, any>;

/** values are an enumeration's values in order, with their captions. */
function useValues(type: unknown): { value: string; label: string }[] {
  const env = useScreen();
  const t = env.view.types?.[String(type ?? "").replace(/\?$/, "")];
  return (t?.values ?? []).map((v) => ({ value: v, label: t?.labels?.[v] ?? v }));
}

const tones = ["default", "processing", "warning", "success"];

/** A state's tone: the first state is neutral, the last is done, the ones between are in progress. */
export function stateTone(i: number, n: number): string {
  if (i <= 0 || n <= 1) return tones[0];
  if (i === n - 1) return tones[3];
  return tones[1];
}

function StateBadge({ value, type, rr }: Any) {
  const values = useValues(type);
  const label = useLabel();
  if (value === null || value === undefined) return null;
  const i = values.findIndex((v) => v.value === value);
  return <ATag {...rr.root} color={stateTone(i, values.length)}>{label(type, value)}</ATag>;
}

function Stepper({ value, type, rr }: Any) {
  const values = useValues(type);
  const current = values.findIndex((v) => v.value === value);
  return (
    <div {...rr.root}>
      <Steps size="small" current={Math.max(current, 0)} items={values.map((v) => ({ title: v.label }))} />
    </div>
  );
}

/** left formats the time to a moment: 1:05:09, 4:59, 0:07. */
export function left(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function Countdown({ value, rr }: Any) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!value) return null;
  const ms = new Date(String(value)).getTime() - now;
  return (
    <Typography.Text {...rr.root} type={ms <= 0 ? "danger" : undefined} style={{ fontVariantNumeric: "tabular-nums" }}>
      {ms <= 0 ? t("overdue") : left(ms)}
    </Typography.Text>
  );
}

/**
 * StreamText (plan 0065): while the field is empty, the text an external
 * system streams for the record; then the field, the system's whole answer.
 * The subscription opens once the field is empty and closes when it is
 * set or the primitive leaves the screen.
 */
function StreamText({ value, source, rr }: Any) {
  const [text, setText] = useState("");
  const src = useRef(source);
  src.current = source;
  const empty = value === undefined || value === null || value === "";
  useEffect(() => {
    if (!empty || typeof src.current !== "function") return;
    setText("");
    return src.current((t: string) => setText((x) => x + t));
  }, [empty]);
  const shown = empty ? text : String(value);
  if (!shown) return null;
  return (
    <Typography.Paragraph {...rr.root} style={{ whiteSpace: "pre-wrap", marginBottom: 0 }} aria-busy={empty || undefined}>
      {shown}
    </Typography.Paragraph>
  );
}

function KpiTile({ value, type, caption, rr }: Any) {
  const label = useLabel();
  return (
    <div {...rr.root} style={{ minWidth: 140 }}>
      <Statistic title={caption} value={value === null || value === undefined ? "—" : label(type, value)} />
    </div>
  );
}

function rowsOf(data: unknown): Any[] {
  return (Array.isArray(data) ? data : ((data as Page<Any> | undefined)?.items ?? [])) as Any[];
}

function Chart(p: Any) {
  const rows = rowsOf(p.data);
  const bars = rows.map((r) => ({ label: String(p.label(r)), amount: Number(p.amount(r)) || 0 }));
  const max = Math.max(1, ...bars.map((b) => b.amount));
  return (
    <div {...p.rr.root} style={{ minWidth: 240 }}>
      {p.caption && <Typography.Text strong>{p.caption}</Typography.Text>}
      {/* The labels take the width the longest needs, up to 40%; the bars share the rest. */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(60px, max-content) 1fr", columnGap: 8, rowGap: 4, marginTop: 8, alignItems: "center" }}>
        {bars.map((b, i) => (
          <Fragment key={i}>
            <span title={b.label} style={{ maxWidth: "40vw", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.label}</span>
            <Flex gap={8} align="center">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div role="meter" aria-label={b.label} aria-valuenow={b.amount} aria-valuemin={0} aria-valuemax={max}
                  style={{ height: 14, width: `${(b.amount / max) * 100}%`, minWidth: 2, background: "var(--ant-color-primary, #1677ff)", borderRadius: 3 }} />
              </div>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{b.amount}</span>
            </Flex>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function Timeline(p: Any) {
  const rows = rowsOf(p.data);
  const t = useT();
  return (
    <div {...p.rr.root}>
      <ATimeline items={rows.map((row, i) => ({
        key: i,
        children: <Space wrap {...p.rr.item(row)}>{((p.children ?? []) as RowItem<Any>[]).map((c) => <span key={c.key}>{c.render(row, i)}</span>)}</Space>,
      }))} />
      {p.hasMore && <AButton {...p.rr.more} onClick={p.loadMore}>{t("more")}</AButton>}
    </div>
  );
}

/** size formats a byte count: 512 B, 1.5 KB, 2.3 MB. */
export function size(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function asFile(v: unknown): FileValue | null {
  const f = v as FileValue | null;
  return f && typeof f === "object" && typeof f.id === "string" ? f : null;
}

/**
 * useObjectURL reads a file's content with the session and gives it a URL,
 * or "failed" when the engine has no content for it.
 */
function useObjectURL(f: FileValue | null): string | undefined {
  const { api } = useScreen();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!f) return;
    let u: string | undefined;
    let live = true;
    api.download(f).then((b) => {
      u = URL.createObjectURL(b);
      if (live) setUrl(u);
    }, () => live && setUrl(failed));
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [api, f?.id]);
  return url;
}

const failed = "failed";

function FileLink({ value, rr }: Any) {
  const { api } = useScreen();
  const t = useT();
  const [gone, setGone] = useState(false);
  const f = asFile(value);
  if (!f) return null;
  const open = async () => {
    let u: string;
    try {
      u = URL.createObjectURL(await api.download(f));
    } catch {
      setGone(true);
      return;
    }
    window.open(u, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(u), 60_000);
  };
  return (
    <Space {...rr.root}>
      <AButton type="link" style={{ padding: 0 }} onClick={() => void open()}>{f.name}</AButton>
      <Typography.Text type={gone ? "danger" : "secondary"}>{gone ? t("fileUnavailable") : size(f.size)}</Typography.Text>
    </Space>
  );
}

function Thumb({ f }: { f: FileValue }) {
  const url = useObjectURL(f);
  if (url === failed) return <FileLink value={f} rr={{ root: {} }} />;
  return url ? <Image width={96} height={96} style={{ objectFit: "cover" }} src={url} alt={f.name} /> : <span>{f.name}</span>;
}

function Gallery({ value, rr }: Any) {
  const files = ((value ?? []) as unknown[]).map(asFile).filter((f): f is FileValue => f !== null);
  return (
    <Space {...rr.root} wrap>
      {files.map((f) => (f.media.startsWith("image/") ? <Thumb key={f.id} f={f} /> : <FileLink key={f.id} value={f} rr={{ root: {} }} />))}
    </Space>
  );
}

function FileInput({ value, onChange, error, uploadFor, rr }: Any) {
  const { api } = useScreen();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string>(asFile(value)?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const up = await api.upload(file, file.name, uploadFor);
      setName(up.name);
      onChange(up.file);
    } catch (e) {
      setFailed(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  // A file dropped on the field is uploaded as a picked one (compiler plan
  // 0053, U5: from the desktop's file manager into the desktop app too).
  const [over, setOver] = useState(false);
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(false);
      void pick(e.dataTransfer.files?.[0]);
    },
  };
  return (
    <Space {...rr.root} {...drop} wrap style={over ? { outline: "2px dashed currentColor", outlineOffset: 4, borderRadius: 4 } : undefined}>
      <input ref={input} type="file" style={{ display: "none" }} onChange={(e) => void pick(e.target.files?.[0])} />
      <AButton loading={busy} danger={!!error || !!failed} onClick={() => input.current?.click()}>{t("upload")}</AButton>
      {name && <Typography.Text>{name}</Typography.Text>}
      {failed && <Typography.Text type="danger">{failed}</Typography.Text>}
    </Space>
  );
}

/** fileOf is a file a form holds: as a query gave it, or as an upload's token id|media|size|name. */
export function fileOf(v: unknown): FileValue | null {
  if (typeof v === "string") {
    const [id, media, size, ...name] = v.split("|");
    return id && media ? { id, media, size: Number(size) || 0, name: name.join("|") } : null;
  }
  return asFile(v);
}

/**
 * FilesInput uploads several files: images show as thumbnails, other files
 * as links; each may be removed. The value is the files' tokens.
 */
function FilesInput({ value, onChange, error, uploadFor, rr }: Any) {
  const { api } = useScreen();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const files = ((value ?? []) as unknown[]).map(fileOf).filter((f): f is FileValue => f !== null);
  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const added: string[] = [];
      for (const file of Array.from(list)) added.push((await api.upload(file, file.name, uploadFor)).file);
      onChange([...files.map(fileToken), ...added]);
    } catch (e) {
      setFailed(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <Flex {...rr.root} vertical gap={8}>
      <Space wrap>
        {files.map((f, i) => (
          <Space key={f.id + i} data-rr-file={i} align="center">
            {f.media.startsWith("image/") ? <Thumb f={f} /> : <FileLink value={f} rr={{ root: {} }} />}
            <AButton size="small" aria-label="remove" onClick={() => onChange(files.filter((_, j) => j !== i).map(fileToken))}>×</AButton>
          </Space>
        ))}
      </Space>
      <input ref={input} type="file" multiple style={{ display: "none" }} onChange={(e) => void pick(e.target.files)} />
      <Space>
        <AButton loading={busy} danger={!!error || !!failed} onClick={() => input.current?.click()}>{t("upload")}</AButton>
        {failed && <Typography.Text type="danger">{failed}</Typography.Text>}
      </Space>
    </Flex>
  );
}

function PhoneInput({ value, onChange, error, rr }: Any) {
  return (
    <Input {...rr.root} type="tel" inputMode="tel" autoComplete="tel" status={error ? "error" : undefined}
      value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value.replace(/[^\d+()\- ]/g, ""))} />
  );
}

/**
 * DevicePushToken is the device's token for notifications (compiler plan 0053,
 * U4): the browser's Web Push subscription with the engine's key, else in
 * test mode a token the device keeps. An untouched field asks the device;
 * one emptied on purpose stays empty.
 */
function DevicePushToken({ value, onChange, error, rr }: Any) {
  const { manifest } = useScreen();
  const { lang } = useLang();
  const t = useT();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (value !== undefined && value !== null) return;
    let stopped = false;
    pushSubscription(manifest.pushKey ?? "")
      .catch((e: unknown) => {
        setProblem(translate(lang, "pushRefused", { why: String(e) }));
        return null;
      })
      .then((sub) => {
        if (!stopped && (sub || manifest.test)) onChange(sub ?? deviceToken());
        else if (!stopped && !sub) setProblem((p) => p || translate(lang, "pushRefused", { why: "no Web Push" }));
      });
    return () => {
      stopped = true;
    };
  }, [value, onChange, manifest.pushKey, manifest.test, lang]);
  return (
    <Flex {...rr.root} vertical gap={4}>
      <Typography.Text type="secondary">{value ? t("pushReady") : t("pushAsking")}</Typography.Text>
      {problem && <Typography.Text type="warning">{problem}</Typography.Text>}
      {error && <Typography.Text type="danger">{String(error)}</Typography.Text>}
    </Flex>
  );
}

/**
 * SuggestInput is a text input with suggestions from a query or an external
 * system's query (plan 0026): a chosen suggestion sets its key, and typed
 * text stays the value when nothing is chosen.
 */
function SuggestInput(p: Any) {
  const [options, setOptions] = useState<{ value: string; label: string }[]>([]);
  const seq = useRef(0);
  const search = async (text: string) => {
    const n = ++seq.current;
    if (!text.trim()) {
      setOptions([]);
      return;
    }
    try {
      const rows = ((await p.suggest(text)) ?? []) as Any[];
      if (n === seq.current) setOptions(rows.map((r) => ({ value: String(p.keyOf(r)), label: String(p.label(r)) })));
    } catch {
      if (n === seq.current) setOptions([]);
    }
  };
  return (
    <AutoComplete {...p.rr.root} style={{ minWidth: 280 }} value={(p.value as string) ?? ""} options={options}
      status={p.error ? "error" : undefined} onSearch={(t) => void search(t)} onChange={(v) => p.onChange(v || undefined)} />
  );
}

/** The primitives of this file by their names in std/ui.rr. */
export const more = { StateBadge, Stepper, Countdown, StreamText, KpiTile, Chart, Timeline, FileLink, Gallery, FileInput, FilesInput, PhoneInput, DevicePushToken, SuggestInput };
