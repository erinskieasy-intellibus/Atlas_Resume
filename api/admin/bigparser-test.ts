import {
  BigParserRequestError,
  claimBigParserBlankColumn,
  ensureBigParserTestColumns,
  getBigParserSnapshot,
  insertBigParserTestRow,
  renameBigParserColumn,
  type BigParserColumnCreateInput,
  type BigParserColumnRenameInput,
  type BigParserTestInput
} from "../lib/bigParser.js";
import { requireAdminUser } from "../lib/auth.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";

const trimValue = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const parseNumberValue = (value: unknown) => {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? parsed : undefined;
};

const parseInput = async (request: Request): Promise<BigParserTestInput> => {
  const body = (await request.json()) as Record<string, unknown>;
  return {
    name: trimValue(body.name),
    email: trimValue(body.email),
    role: trimValue(body.role),
    notes: trimValue(body.notes),
    source: trimValue(body.source) || "Atlas admin test"
  };
};

const parseColumnAction = async (
  request: Request
): Promise<
  | { action: "rename_column"; input: BigParserColumnRenameInput }
  | { action: "claim_blank_column"; input: BigParserColumnCreateInput }
> => {
  const body = (await request.json()) as Record<string, unknown>;
  const action = trimValue(body.action);

  if (action === "rename_column") {
    return {
      action,
      input: {
        columnId: trimValue(body.columnId),
        columnPosition: parseNumberValue(body.columnPosition),
        existingColumnName: trimValue(body.existingColumnName),
        name: trimValue(body.name),
        description: trimValue(body.description)
      }
    };
  }

  if (action === "claim_blank_column") {
    return {
      action,
      input: {
        name: trimValue(body.name),
        description: trimValue(body.description)
      }
    };
  }

  throw new BigParserRequestError("Unsupported BigParser column action.", "parse_request", 400, { action });
};

const handleError = (error: unknown, fallbackPhase: string) => {
  if (error instanceof BigParserRequestError) {
    return json(
      {
        error: error.message,
        details: error.details,
        phase: error.phase,
        status: error.status ?? 502
      },
      { status: error.status && error.status < 500 ? error.status : 502 }
    );
  }

  return serverError(error, fallbackPhase);
};

export async function GET(request: Request) {
  const phase = "bigparser_snapshot";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    return json(await getBigParserSnapshot());
  } catch (error) {
    return handleError(error, phase);
  }
}

export async function PUT(request: Request) {
  const phase = "bigparser_setup";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    return json(await ensureBigParserTestColumns());
  } catch (error) {
    return handleError(error, phase);
  }
}

export async function PATCH(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    const columnAction = await parseColumnAction(request);

    if (columnAction.action === "rename_column") {
      if (!columnAction.input.columnId || !columnAction.input.name) {
        return badRequest("Column ID and name are required.", undefined, phase);
      }

      phase = "bigparser_column_rename";
      return json(await renameBigParserColumn(columnAction.input));
    }

    if (!columnAction.input.name) {
      return badRequest("Column name is required.", undefined, phase);
    }

    phase = "bigparser_column_create";
    return json(await claimBigParserBlankColumn(columnAction.input));
  } catch (error) {
    return handleError(error, phase);
  }
}

export async function POST(request: Request) {
  let phase = "parse_request";

  try {
    const user = await requireAdminUser(request);
    if (user instanceof Response) return user;

    const input = await parseInput(request);
    if (!input.name) {
      return badRequest("Name is required for the BigParser test row.", undefined, phase);
    }

    phase = "bigparser_insert";
    return json(await insertBigParserTestRow(input));
  } catch (error) {
    return handleError(error, phase);
  }
}

export default {
  fetch(request: Request) {
    if (request.method === "GET") return GET(request);
    if (request.method === "PUT") return PUT(request);
    if (request.method === "PATCH") return PATCH(request);
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["GET", "PUT", "PATCH", "POST"]);
  }
};
