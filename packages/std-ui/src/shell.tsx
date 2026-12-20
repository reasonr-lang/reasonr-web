// The app shell (plan 0033, §1.4): a sidebar on wide screens, a header and
// a tab bar on phones, the user menu with the language and the theme, and
// messages as toasts.
import { Button, Dropdown, Layout, Typography, theme as antTheme } from "antd";
import { type ReactNode } from "react";
import { languages as runtimeLanguages, useBrand, useLang, useT, type ShellProps } from "@tycheg/reasonr-runtime";
import { MenuMode } from "./menu";
import { UiProvider, usePhone, useTheme, type Mode } from "./theme";

/** langName is a language by its own name: Deutsch, العربية. */
function langName(l: string): string {
  try {
    const n = new Intl.DisplayNames([l], { type: "language" }).of(l);
    return n ? n.charAt(0).toLocaleUpperCase(l) + n.slice(1) : l;
  } catch {
    return l;
  }
}

/** Shell is the standard app shell inside the theme. */
export function Shell(props: ShellProps) {
  return (
    <UiProvider>
      <Frame {...props} />
    </UiProvider>
  );
}

function Frame({ title, user, menu, messages, content, onLogout }: ShellProps) {
  const phone = usePhone();
  const { token } = antTheme.useToken();
  const t = useT();
  const { lang, setLang, languages = runtimeLanguages } = useLang();
  const logo = useBrand()?.logo;
  const { mode, setMode } = useTheme();
  const userMenu = {
    items: [
      ...(languages.length > 1 ? [{ key: "lang", label: t("language"), children: languages.map((l) => ({ key: "lang:" + l, label: langName(l), disabled: l === lang })) }] : []),
      { key: "theme", label: t("theme"), children: (["light", "dark", "system"] as Mode[]).map((m) => ({ key: "theme:" + m, label: t(m), disabled: m === mode })) },
      { type: "divider" as const },
      { key: "logout", label: t("signOut") },
    ],
    onClick: ({ key }: { key: string }) => {
      if (key === "logout") onLogout();
      else if (key.startsWith("lang:")) setLang(key.slice(5) as never);
      else if (key.startsWith("theme:")) setMode(key.slice(6) as Mode);
    },
  };
  const header = (
    <Layout.Header
      style={{
        background: token.colorBgContainer, borderBottom: `1px solid ${token.colorBorderSecondary}`,
        display: "flex", alignItems: "center", gap: 12, padding: phone ? "0 12px" : "0 24px", position: "sticky", top: 0, zIndex: 10,
      }}
    >
      {phone && logo && <img src={logo} alt="" data-rr="shell:logo" style={{ height: 28 }} />}
      {phone && <Typography.Text strong style={{ flex: 1 }} ellipsis>{title}</Typography.Text>}
      {!phone && <span style={{ flex: 1 }} />}
      <Dropdown menu={userMenu} trigger={["click"]}>
        <Button type="text" data-rr="user">{user}</Button>
      </Dropdown>
      <Button data-rr="shell:logout" onClick={onLogout} style={phone ? { display: "none" } : undefined}>{t("signOut")}</Button>
    </Layout.Header>
  );
  // Messages and notifications are toasts at the top right (plan 0033).
  const toasts = (
    <div data-rr="toasts" style={{ position: "fixed", top: phone ? 60 : 72, right: 16, left: phone ? 16 : undefined, zIndex: 1000,
      display: "flex", flexDirection: "column", gap: 8, maxWidth: 360, pointerEvents: "none" }}>
      <style>{`[data-rr="toasts"] [data-rr="messages"] > div { background: ${token.colorBgElevated}; color: ${token.colorText};
        box-shadow: ${token.boxShadowSecondary}; border-radius: ${token.borderRadiusLG}px; border-left: 3px solid ${token.colorInfo};
        padding: 10px 14px; margin-bottom: 8px; pointer-events: auto; display: flex; gap: 12px; align-items: flex-start; }
        [data-rr="toasts"] [data-rr="messages"] > .rr-error { border-left-color: ${token.colorError}; }
        .rr-tabs .ant-tabs-tab a { color: inherit; }
        [data-rr="toasts"] [data-rr="close"] { margin-left: auto; padding: 0; border: 0; background: none; cursor: pointer;
        color: ${token.colorTextSecondary}; font-size: 16px; line-height: 20px; }`}</style>
      {messages}
    </div>
  );
  const body = (
    <Layout.Content style={{ padding: phone ? 12 : 24, paddingBottom: phone ? 72 : 24, maxWidth: 1400, width: "100%", margin: "0 auto" }}>
      {content as ReactNode}
    </Layout.Content>
  );
  // The page around the app: no browser margin, the theme's background.
  const page = <style>{`body { margin: 0; background: ${token.colorBgLayout}; }`}</style>;
  // On a phone the menu is a tab bar at the bottom (plan 0033). The screen
  // keeps its place in the tree either way: a turned phone does not reload it.
  return (
    <Layout style={{ minHeight: "100vh" }}>
      {page}
      {!phone && (
        <Layout.Sider theme="light" width={232} style={{ borderRight: `1px solid ${token.colorBorderSecondary}`, background: token.colorBgContainer }}>
          {logo && <img src={logo} alt="" data-rr="shell:logo" style={{ height: 32, margin: "20px 24px 0", display: "block" }} />}
          <Typography.Title level={5} style={{ padding: "20px 24px 4px", margin: 0 }}>{title}</Typography.Title>
          {menu}
        </Layout.Sider>
      )}
      <Layout>
        {header}
        {toasts}
        {body}
      </Layout>
      {phone && (
        <nav data-rr="tabbar" style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 20, background: token.colorBgContainer,
          borderTop: `1px solid ${token.colorBorderSecondary}`, paddingBottom: "env(safe-area-inset-bottom)" }}>
          <MenuMode.Provider value="horizontal">{menu}</MenuMode.Provider>
        </nav>
      )}
    </Layout>
  );
}
