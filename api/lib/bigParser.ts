import { getBigParserConfig } from "./env.js";

export const BIGPARSER_TEST_COLUMNS = [
  { key: "name", columnName: "Name", columnDesc: "Test contact name." },
  { key: "email", columnName: "Email", columnDesc: "Test contact email." },
  { key: "role", columnName: "Role", columnDesc: "Test role or title." },
  { key: "notes", columnName: "Notes", columnDesc: "Short test note." },
  { key: "source", columnName: "Source", columnDesc: "Source of the test row." },
  { key: "createdAt", columnName: "Created At", columnDesc: "Timestamp created by Atlas Resumes." }
] as const;

type BigParserTestColumn = (typeof BIGPARSER_TEST_COLUMNS)[number];
type BigParserColumnKey = BigParserTestColumn["key"];
type JsonObject = Record<string, unknown>;

export type BigParserTestInput = Partial<Record<Exclude<BigParserColumnKey, "createdAt">, string>>;

export type BigParserTestRow = Partial<Record<BigParserColumnKey, string>> & {
  rowId?: string;
};

export interface BigParserSnapshot {
  gridId: string;
  columns: string[];
  missingColumns: string[];
  rows: BigParserTestRow[];
  refreshedAt: string;
}

export class BigParserRequestError extends Error {
  phase: string;
  status?: number;
  details?: unknown;

  constructor(message: string, phase: string, status?: number, details?: unknown) {
    super(message);
    this.name = "BigParserRequestError";
    this.phase = phase;
    this.status = status;
    this.details = details;
  }
}

const normalizeBaseUrl = (baseUrl: string) => {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return trimmed.endsWith("/api/v2") ? trimmed : `${trimmed}/api/v2`;
};

const buildUrl = (path: string) => {
  const config = getBigParserConfig();
  return `${normalizeBaseUrl(config.baseUrl)}${path.startsWith("/") ? path : `/${path}`}`;
};

const isObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null;

const parseResponseBody = async (response: Response) => {
  const rawBody = await response.text();
  if (!rawBody) return null;

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return rawBody;
  }
};

const requestBigParser = async <T>(path: string, phase: string, init: RequestInit = {}): Promise<T> => {
  const config = getBigParserConfig();
  const response = await fetch(buildUrl(path), {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${config.authId}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers
    }
  });
  const body = await parseResponseBody(response);

  if (!response.ok) {
    const preview = typeof body === "string" ? body.slice(0, 240) : body;
    throw new BigParserRequestError(`BigParser ${phase} failed with HTTP ${response.status}.`, phase, response.status, {
      path,
      response: preview
    });
  }

  return body as T;
};

const extractColumnNames = (metadata: unknown): string[] => {
  if (!isObject(metadata)) return [];
  const columns = metadata.columns;

  if (Array.isArray(columns)) {
    return columns
      .map((column) => {
        if (typeof column === "string") return column;
        if (!isObject(column)) return "";
        return String(column.columnName || column.name || column.label || "").trim();
      })
      .filter(Boolean);
  }

  if (isObject(columns)) return Object.keys(columns);
  return [];
};

const getCell = (source: JsonObject, column: BigParserTestColumn) => {
  const value = source[column.columnName] ?? source[column.key];
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
};

const extractRowSource = (row: unknown): JsonObject => {
  if (!isObject(row)) return {};

  for (const key of ["data", "rowData", "values", "cells"]) {
    const nested = row[key];
    if (isObject(nested)) return nested;
  }

  return row;
};

const extractRowId = (row: unknown) => {
  if (!isObject(row)) return undefined;
  const value = row.rowId ?? row.id ?? row._id;
  return typeof value === "string" ? value : undefined;
};

const arrayToObjectRow = (row: unknown[], columns: string[]): BigParserTestRow => {
  const hasRowId = row.length === columns.length + 1;
  const offset = hasRowId ? 1 : 0;
  const source = columns.reduce<JsonObject>(
    (current, columnName, index) => ({
      ...current,
      [columnName]: row[index + offset]
    }),
    {}
  );
  const rowId = hasRowId && typeof row[0] === "string" ? row[0] : undefined;
  const normalized = BIGPARSER_TEST_COLUMNS.reduce<BigParserTestRow>(
    (current, column) => ({
      ...current,
      [column.key]: getCell(source, column)
    }),
    {}
  );

  return rowId ? { rowId, ...normalized } : normalized;
};

const toTestRow = (row: unknown, columns: string[] = []): BigParserTestRow => {
  if (Array.isArray(row)) return arrayToObjectRow(row, columns);

  const source = extractRowSource(row);
  const normalized = BIGPARSER_TEST_COLUMNS.reduce<BigParserTestRow>(
    (current, column) => ({
      ...current,
      [column.key]: getCell(source, column)
    }),
    {}
  );
  const rowId = extractRowId(row);
  return rowId ? { rowId, ...normalized } : normalized;
};

const findRowsArray = (data: unknown): unknown[] => {
  if (Array.isArray(data)) return data;
  if (!isObject(data)) return [];

  const candidates = [
    data.rows,
    data.data,
    data.results,
    data.records,
    isObject(data.response) ? data.response.rows : undefined,
    isObject(data.response) ? data.response.data : undefined
  ];

  return candidates.find(Array.isArray) ?? [];
};

export const getBigParserMetadata = async () => {
  const { testGridId } = getBigParserConfig();
  return requestBigParser<JsonObject>(`/grid/${testGridId}/query_metadata`, "metadata_fetch");
};

export const getBigParserRows = async (columns?: string[]): Promise<BigParserTestRow[]> => {
  const { testGridId } = getBigParserConfig();
  const columnNames = columns ?? extractColumnNames(await getBigParserMetadata());
  const data = await requestBigParser<unknown>(`/grid/${testGridId}/search`, "row_search", {
    method: "POST",
    body: JSON.stringify({
      query: {
        pagination: {
          startRow: 0,
          rowCount: 50
        },
        sendRowIdsInResponse: true
      }
    })
  });

  return findRowsArray(data).map((row) => toTestRow(row, columnNames));
};

export const getBigParserSnapshot = async (): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const metadata = await getBigParserMetadata();
  const columns = extractColumnNames(metadata);
  const rows = await getBigParserRows(columns);
  const missingColumns = BIGPARSER_TEST_COLUMNS.map((column) => column.columnName).filter(
    (columnName) => !columns.includes(columnName)
  );

  return {
    gridId: testGridId,
    columns,
    missingColumns,
    rows,
    refreshedAt: new Date().toISOString()
  };
};

export const ensureBigParserTestColumns = async (): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const metadata = await getBigParserMetadata();
  const columns = extractColumnNames(metadata);
  const missingColumns = BIGPARSER_TEST_COLUMNS.filter((column) => !columns.includes(column.columnName));

  if (missingColumns.length) {
    await requestBigParser<unknown>(`/grid/${testGridId}/add_columns`, "column_setup", {
      method: "POST",
      body: JSON.stringify({
        newColumns: missingColumns.map(({ columnName, columnDesc }) => ({ columnName, columnDesc }))
      })
    });
  }

  return getBigParserSnapshot();
};

export const insertBigParserTestRow = async (input: BigParserTestInput): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const row = BIGPARSER_TEST_COLUMNS.reduce<JsonObject>((current, column) => {
    const value = column.key === "createdAt" ? new Date().toISOString() : input[column.key] ?? "";
    return {
      ...current,
      [column.columnName]: value
    };
  }, {});

  await requestBigParser<unknown>(`/grid/${testGridId}/rows/create`, "row_insert", {
    method: "POST",
    body: JSON.stringify({
      insert: {
        rows: [row]
      }
    })
  });

  return getBigParserSnapshot();
};
