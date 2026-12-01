export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what: string) =>
  new HttpError(404, 'NOT_FOUND', `${what} not found`);

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

export function errorResponse(err: unknown, headers: Record<string, string>): Response {
  if (err instanceof HttpError) {
    const error: Record<string, unknown> = { code: err.code, message: err.message };
    if (err.details !== undefined) error.details = err.details;
    return jsonResponse({ success: false, error }, err.status, headers);
  }
  const message = err instanceof Error ? err.message : String(err);
  // Database constraint failures surface as clean client errors, not 500s.
  if (message.includes('UNIQUE constraint failed')) {
    return jsonResponse(
      { success: false, error: { code: 'CONFLICT', message: 'A matching record already exists' } },
      409,
      headers,
    );
  }
  if (message.includes('CHECK constraint failed') || message.includes('FOREIGN KEY constraint failed')) {
    return jsonResponse(
      { success: false, error: { code: 'UNPROCESSABLE', message: 'The data breaks a database rule' } },
      422,
      headers,
    );
  }
  console.error('Unhandled error:', message);
  return jsonResponse(
    { success: false, error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } },
    500,
    headers,
  );
}
