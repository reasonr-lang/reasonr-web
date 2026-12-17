// The inputs of a query's parameters above its rows: a table's, a list's,
// a chart's.
import { Space, Typography } from "antd";
import type { Item } from "@tycheg/reasonr-runtime";

export function Filters({ filters }: { filters?: Item[] }) {
  if (!filters?.length) return null;
  return (
    <Space wrap style={{ marginBottom: 12 }}>
      {filters.map((f) => (
        <Space key={f.key}>
          <Typography.Text type="secondary">{f.label}</Typography.Text>
          {f.node}
        </Space>
      ))}
    </Space>
  );
}
