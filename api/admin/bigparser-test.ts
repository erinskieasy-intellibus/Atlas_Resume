import {
  BigParserRequestError,
  ensureBigParserTestColumns,
  getBigParserSnapshot,
  insertBigParserTestRow,
  type BigParserTestInput
} from "../lib/bigParser.js";
import { requireAdminUser } from "../lib/auth.js";
import { badRequest, json, methodNotAllowed, serverError } from "../lib/http.js";

const trimValue = (value: unknown) => (typeof value === "string" ? value.trim() : "");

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
    if (request.method === "POST") return POST(request);
    return methodNotAllowed(["GET", "PUT", "POST"]);
  }
};
