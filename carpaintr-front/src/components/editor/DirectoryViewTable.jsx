import { Table, Tag } from "rsuite";
import {
  File as FileIcon,
  Folder as FolderIcon,
  FileJson,
  FileText,
  FileSignature,
  FileSpreadsheet,
  ScrollText,
} from "lucide-react";
import {
  useLocale,
  registerTranslations,
} from "../../localization/LocaleContext";
import Trans from "../../localization/Trans";
import { ORIGIN_OVERRIDDEN } from "./mergeFileTrees";

const { Column, HeaderCell, Cell } = Table;

registerTranslations("ua", {
  "Data Source": "Джерело даних",
  Table: "Таблиця",
  "Text File": "Текстовий файл",
  License: "Ліцензія",
  "Log File": "Файл журналу",
  File: "Файл",
  Directory: "Папка",
  Overridden: "Перевизначено",
});

function getFileType(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  switch (ext) {
    case "json":
    case "yaml":
    case "yml":
      return "Data Source";
    case "csv":
      return "Table";
    case "txt":
    case "md":
      return "Text File";
    case "jwt":
      return "License";
    case "log":
      return "Log File";
    default:
      return "File";
  }
}

function getIcon(node) {
  if (!node.isFile) return <FolderIcon size={18} />;
  const ext = node.label.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "json":
    case "yaml":
    case "yml":
      return <FileJson size={18} />;
    case "csv":
      return <FileSpreadsheet size={18} />;
    case "txt":
    case "md":
      return <FileText size={18} />;
    case "jwt":
      return <FileSignature size={18} />;
    case "log":
      return <ScrollText size={18} />;
    default:
      return <FileIcon size={18} />;
  }
}

function renderNameWithExtension(label) {
  const dotIndex = label.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === label.length - 1) return label;

  const name = label.slice(0, dotIndex);
  const ext = label.slice(dotIndex);

  return (
    <span>
      {name}
      <span style={{ color: "#999", fontSize: "0.85em" }}>{ext}</span>
    </span>
  );
}

export default function DirectoryViewTable({
  value,
  onFileClick,
  onDirectoryClick,
}) {
  const data = value;
  const { str } = useLocale();

  return (
    <Table
      data={data}
      autoHeight
      bordered
      cellBordered
      style={{ width: "100%" }}
      rowHeight={50}
      hover
      onRowClick={(rowData) => {
        if (rowData.isFile) {
          onFileClick?.(rowData.value);
        } else {
          onDirectoryClick?.(rowData);
        }
      }}
    >
      <Column flexGrow={2} align="left" fixed>
        <HeaderCell>
          <Trans>Name</Trans>
        </HeaderCell>
        <Cell style={{ cursor: "pointer", paddingTop: 4, paddingBottom: 4 }}>
          {(rowData) => (
            <div
              style={{ display: "flex", alignItems: "center", gap: 8 }}
              key={rowData.label}
              data-testid={`file-entry-${rowData.label}`}
            >
              <span style={{ display: "flex", flexShrink: 0 }}>
                {getIcon(rowData)}
              </span>
              {/* The flag sits under the name so narrow screens keep it. */}
              <div style={{ minWidth: 0, lineHeight: "20px" }}>
                <div
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {renderNameWithExtension(rowData.label)}
                </div>
                {rowData.origin === ORIGIN_OVERRIDDEN && (
                  <Tag
                    size="sm"
                    color="orange"
                    style={{ display: "table", lineHeight: "16px", paddingTop: 0, paddingBottom: 0 }}
                    data-testid={`file-overridden-${rowData.label}`}
                  >
                    <Trans>Overridden</Trans>
                  </Tag>
                )}
              </div>
            </div>
          )}
        </Cell>
      </Column>

      <Column flexGrow={1} align="left">
        <HeaderCell>
          <Trans>Type</Trans>
        </HeaderCell>
        <Cell>
          {(rowData) =>
            str(rowData.isFile ? getFileType(rowData.label) : "Directory")
          }
        </Cell>
      </Column>
    </Table>
  );
}
