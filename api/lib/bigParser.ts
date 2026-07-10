import { getBigParserConfig } from "./env.js";

const DISPLAY_HEADER_COLUMN_NAME = "Display Header";
const ATLAS_COLUMN_ID_PATTERN = /^\[atlas:id=([a-z0-9_-]+)\]\s*/i;

export const BIGPARSER_TEST_COLUMNS = [
  { key: "name", id: "name", columnName: "Name", columnDesc: "Test contact name." },
  { key: "email", id: "email", columnName: "Email", columnDesc: "Test contact email." },
  { key: "role", id: "role", columnName: "Role", columnDesc: "Test role or title." },
  { key: "notes", id: "notes", columnName: "Notes", columnDesc: "Short test note." },
  { key: "source", id: "source", columnName: "Source", columnDesc: "Source of the test row." },
  { key: "createdAt", id: "created_at", columnName: "Created At", columnDesc: "Timestamp created by Atlas Resumes." },
  {
    key: "dataDictionary",
    id: "data_dictionary",
    columnName: "Data Dictionary",
    columnDesc: "JSON data dictionary containing Atlas column IDs, current names, and descriptions."
  }
] as const;

type BigParserTestColumn = (typeof BIGPARSER_TEST_COLUMNS)[number];
type BigParserColumnKey = BigParserTestColumn["key"];
type JsonObject = Record<string, unknown>;

export type BigParserTestInput = Partial<Record<Exclude<BigParserColumnKey, "createdAt" | "dataDictionary">, string>>;

export type BigParserTestRow = Partial<Record<BigParserColumnKey, string>> & {
  rowId?: string;
};

export interface BigParserColumnDictionaryEntry {
  id: string;
  columnId: string;
  name: string;
  description: string;
  position: number;
  isBlank: boolean;
  tracked: boolean;
}

export interface BigParserSnapshot {
  gridId: string;
  columns: string[];
  dataDictionary: BigParserColumnDictionaryEntry[];
  missingColumns: string[];
  rows: BigParserTestRow[];
  refreshedAt: string;
}

export interface BigParserColumnRenameInput {
  columnId: string;
  name: string;
  description?: string;
}

export interface BigParserColumnCreateInput {
  name: string;
  description?: string;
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

const trimString = (value: unknown) => (typeof value === "string" ? value.trim() : "");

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

const stripAtlasColumnId = (description: string) => description.replace(ATLAS_COLUMN_ID_PATTERN, "").trim();

const extractAtlasColumnId = (description: string) => {
  const match = description.match(ATLAS_COLUMN_ID_PATTERN);
  return match?.[1];
};

const withAtlasColumnId = (id: string, description: string) => {
  const body = stripAtlasColumnId(description);
  return body ? `[atlas:id=${id}] ${body}` : `[atlas:id=${id}]`;
};

const normalizeComparable = (value: string) => value.trim().toLowerCase();

const isDisplayHeaderColumn = (name: string) => normalizeComparable(name) === normalizeComparable(DISPLAY_HEADER_COLUMN_NAME);

const toColumnId = (name: string) => {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "column";
};

const createUniqueColumnId = (name: string, dictionary: BigParserColumnDictionaryEntry[]) => {
  const existingIds = new Set(dictionary.map((column) => column.id));
  const baseId = toColumnId(name);
  let candidate = baseId;
  let suffix = 2;

  while (existingIds.has(candidate)) {
    candidate = `${baseId}_${suffix}`;
    suffix += 1;
  }

  return candidate;
};

const extractColumnId = (column: JsonObject, fallback: string) => {
  const candidates = [
    column.columnId,
    column.columnID,
    column.colId,
    column.colID,
    column.id,
    column._id,
    column.fieldId,
    column.fieldID
  ];
  const found = candidates.map(trimString).find(Boolean);
  return found || fallback;
};

const extractColumnName = (column: JsonObject, fallback = "") =>
  trimString(column.columnName || column.name || column.label || column.header || fallback);

const extractColumnDescription = (column: JsonObject) =>
  trimString(column.columnDesc || column.description || column.desc || column.comment || column.helpText);

const findLibraryColumn = (
  column: Pick<BigParserColumnDictionaryEntry, "name" | "description">,
  usedLibraryIds: Set<string>
) => {
  const description = normalizeComparable(stripAtlasColumnId(column.description));
  const name = normalizeComparable(column.name);

  return BIGPARSER_TEST_COLUMNS.find((libraryColumn) => {
    if (usedLibraryIds.has(libraryColumn.id)) return false;
    return (
      normalizeComparable(libraryColumn.columnName) === name ||
      normalizeComparable(libraryColumn.columnDesc) === description
    );
  });
};

const extractColumnMetadata = (metadata: unknown): BigParserColumnDictionaryEntry[] => {
  if (!isObject(metadata)) return [];
  const columns = metadata.columns;
  const usedLibraryIds = new Set<string>();

  const toDictionaryEntry = (
    name: string,
    description: string,
    position: number,
    fallbackId: string,
    rawColumn?: JsonObject
  ): BigParserColumnDictionaryEntry => {
    const rawDescription = description.trim();
    const atlasId = extractAtlasColumnId(rawDescription);
    const libraryColumn = atlasId ? undefined : findLibraryColumn({ name, description: rawDescription }, usedLibraryIds);
    const id = atlasId || libraryColumn?.id || fallbackId;

    if (atlasId) usedLibraryIds.add(atlasId);
    if (libraryColumn) usedLibraryIds.add(libraryColumn.id);

    const visibleDescription = stripAtlasColumnId(rawDescription) || libraryColumn?.columnDesc || "";

    return {
      id,
      columnId: rawColumn ? extractColumnId(rawColumn, fallbackId) : fallbackId,
      name,
      description: visibleDescription,
      position,
      isBlank: isDisplayHeaderColumn(name),
      tracked: !isDisplayHeaderColumn(name)
    };
  };

  if (Array.isArray(columns)) {
    return columns
      .map((column, index) => {
        const fallbackId = `column-${index + 1}`;
        if (typeof column === "string") return toDictionaryEntry(column.trim(), "", index, fallbackId);
        if (!isObject(column)) return undefined;
        const name = extractColumnName(column);
        if (!name) return undefined;
        return toDictionaryEntry(name, extractColumnDescription(column), index, fallbackId, column);
      })
      .filter((column): column is BigParserColumnDictionaryEntry => Boolean(column));
  }

  if (isObject(columns)) {
    return Object.entries(columns)
      .map(([key, value], index) => {
        const fallbackId = trimString(key) || `column-${index + 1}`;
        if (isObject(value)) {
          const name = extractColumnName(value, fallbackId);
          return toDictionaryEntry(name, extractColumnDescription(value), index, fallbackId, value);
        }

        return toDictionaryEntry(fallbackId, "", index, fallbackId);
      })
      .filter((column) => Boolean(column.name));
  }

  return [];
};

const extractColumnNames = (metadata: unknown): string[] => extractColumnMetadata(metadata).map((column) => column.name);

const findDictionaryColumn = (dictionary: BigParserColumnDictionaryEntry[], columnId: string) =>
  dictionary.find((column) => column.id === columnId || column.columnId === columnId);

const resolveLibraryColumn = (dictionary: BigParserColumnDictionaryEntry[], column: BigParserTestColumn) =>
  findDictionaryColumn(dictionary, column.id) ||
  dictionary.find(
    (entry) =>
      normalizeComparable(entry.name) === normalizeComparable(column.columnName) ||
      normalizeComparable(entry.description) === normalizeComparable(column.columnDesc)
  );

const getCell = (source: JsonObject, column: BigParserTestColumn, dictionary: BigParserColumnDictionaryEntry[]) => {
  const dictionaryColumn = resolveLibraryColumn(dictionary, column);
  const value = (dictionaryColumn ? source[dictionaryColumn.name] : undefined) ?? source[column.columnName] ?? source[column.key];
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

const arrayToObjectRow = (row: unknown[], dictionary: BigParserColumnDictionaryEntry[]): BigParserTestRow => {
  const columns = dictionary.map((column) => column.name);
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
      [column.key]: getCell(source, column, dictionary)
    }),
    {}
  );

  return rowId ? { rowId, ...normalized } : normalized;
};

const toTestRow = (row: unknown, dictionary: BigParserColumnDictionaryEntry[] = []): BigParserTestRow => {
  if (Array.isArray(row)) return arrayToObjectRow(row, dictionary);

  const source = extractRowSource(row);
  const normalized = BIGPARSER_TEST_COLUMNS.reduce<BigParserTestRow>(
    (current, column) => ({
      ...current,
      [column.key]: getCell(source, column, dictionary)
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

export const getBigParserRows = async (dictionary?: BigParserColumnDictionaryEntry[]): Promise<BigParserTestRow[]> => {
  const { testGridId } = getBigParserConfig();
  const dataDictionary = dictionary ?? extractColumnMetadata(await getBigParserMetadata());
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

  return findRowsArray(data).map((row) => toTestRow(row, dataDictionary));
};

export const getBigParserSnapshot = async (): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const metadata = await getBigParserMetadata();
  const dataDictionary = extractColumnMetadata(metadata);
  const columns = dataDictionary.map((column) => column.name);
  const rows = await getBigParserRows(dataDictionary);
  const missingColumns = BIGPARSER_TEST_COLUMNS.filter((column) => !resolveLibraryColumn(dataDictionary, column)).map(
    (column) => column.columnName
  );

  return {
    gridId: testGridId,
    columns,
    dataDictionary,
    missingColumns,
    rows,
    refreshedAt: new Date().toISOString()
  };
};

export const ensureBigParserTestColumns = async (): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const metadata = await getBigParserMetadata();
  const dataDictionary = extractColumnMetadata(metadata);
  const missingColumns = BIGPARSER_TEST_COLUMNS.filter((column) => !resolveLibraryColumn(dataDictionary, column));

  if (missingColumns.length) {
    await requestBigParser<unknown>(`/grid/${testGridId}/add_columns`, "column_setup", {
      method: "POST",
      body: JSON.stringify({
        newColumns: missingColumns.map(({ id, columnName, columnDesc }) => ({
          columnName,
          columnDesc: withAtlasColumnId(id, columnDesc)
        }))
      })
    });
  }

  return getBigParserSnapshot();
};

const serializeDataDictionary = (dictionary: BigParserColumnDictionaryEntry[]) =>
  JSON.stringify(
    dictionary
      .filter((column) => column.tracked)
      .map(({ id, name, description }) => ({
        id,
        name,
        description
      }))
  );

export const insertBigParserTestRow = async (input: BigParserTestInput): Promise<BigParserSnapshot> => {
  const { testGridId } = getBigParserConfig();
  const dataDictionary = extractColumnMetadata(await getBigParserMetadata());
  const row = BIGPARSER_TEST_COLUMNS.reduce<JsonObject>((current, column) => {
    const dictionaryColumn = resolveLibraryColumn(dataDictionary, column);
    if (!dictionaryColumn) return current;

    const value =
      column.key === "createdAt"
        ? new Date().toISOString()
        : column.key === "dataDictionary"
          ? serializeDataDictionary(dataDictionary)
          : input[column.key] ?? "";
    return {
      ...current,
      [dictionaryColumn.name]: value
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

const buildColumnUpdatePayload = (
  column: BigParserColumnDictionaryEntry,
  name: string,
  description: string,
  id = column.id
) => ({
  columnId: column.columnId,
  id: column.columnId,
  oldColumnName: column.name,
  columnName: name,
  newColumnName: name,
  columnDesc: withAtlasColumnId(id, description),
  description: withAtlasColumnId(id, description),
  columnIndex: column.position,
  columnPosition: column.position + 1
});

const updateBigParserColumn = async (
  column: BigParserColumnDictionaryEntry,
  name: string,
  description: string,
  id = column.id
) => {
  const { testGridId } = getBigParserConfig();
  const update = buildColumnUpdatePayload(column, name, description, id);
  const attempts = [
    {
      path: `/grid/${testGridId}/update_columns`,
      body: { updatedColumns: [update] }
    },
    {
      path: `/grid/${testGridId}/update_columns`,
      body: { columns: [update] }
    },
    {
      path: `/grid/${testGridId}/columns/update`,
      body: update
    }
  ];
  const failures: unknown[] = [];

  for (const attempt of attempts) {
    try {
      await requestBigParser<unknown>(attempt.path, "column_rename", {
        method: "POST",
        body: JSON.stringify(attempt.body)
      });
      return;
    } catch (error) {
      failures.push(error instanceof BigParserRequestError ? error.details : error);
    }
  }

  throw new BigParserRequestError("BigParser column rename failed.", "column_rename", 502, { attempts: failures });
};

export const renameBigParserColumn = async (input: BigParserColumnRenameInput): Promise<BigParserSnapshot> => {
  const name = input.name.trim();
  if (!name) {
    throw new BigParserRequestError("Column name is required.", "column_rename", 400);
  }

  const dataDictionary = extractColumnMetadata(await getBigParserMetadata());
  const column = findDictionaryColumn(dataDictionary, input.columnId);

  if (!column) {
    throw new BigParserRequestError("Column was not found in the BigParser data dictionary.", "column_rename", 404, {
      columnId: input.columnId
    });
  }

  await updateBigParserColumn(column, name, input.description ?? column.description);
  return getBigParserSnapshot();
};

export const claimBigParserBlankColumn = async (input: BigParserColumnCreateInput): Promise<BigParserSnapshot> => {
  const name = input.name.trim();
  if (!name || isDisplayHeaderColumn(name)) {
    throw new BigParserRequestError("Enter a column name other than Display Header.", "column_create", 400);
  }

  const { testGridId } = getBigParserConfig();
  const dataDictionary = extractColumnMetadata(await getBigParserMetadata());
  const blankColumn = [...dataDictionary].reverse().find((column) => column.isBlank);
  const columnId = createUniqueColumnId(name, dataDictionary);
  const description = input.description?.trim() ?? "";

  if (blankColumn) {
    await updateBigParserColumn(blankColumn, name, description, columnId);
  } else {
    await requestBigParser<unknown>(`/grid/${testGridId}/add_columns`, "column_create", {
      method: "POST",
      body: JSON.stringify({
        newColumns: [
          {
            columnName: name,
            columnDesc: withAtlasColumnId(columnId, description)
          }
        ]
      })
    });
  }

  return getBigParserSnapshot();
};
