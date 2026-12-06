import "server-only";

// Parse a response body as JSON. Services in an outage or maintenance can
// answer 200 with an HTML page; this names the service in the error instead
// of surfacing a bare "Unexpected token '<'".
export async function readJson<T>(res: Response, service: string): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${service} sent non-JSON (likely down or in maintenance): ${text.slice(0, 120)}`);
  }
}
