import { z } from "zod";
import { authorizeTerminalByCode, setTerminalCookie } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { seedDatabaseIfEmpty } from "@/lib/seed-data";

const terminalSchema = z.object({
  code: z.string().min(3),
  token: z.string().min(4),
});

export async function POST(request: Request) {
  try {
    await seedDatabaseIfEmpty();
    const body = terminalSchema.parse(await request.json());
    const terminal = await authorizeTerminalByCode(body.code, body.token);
    if (!terminal) {
      return jsonOk(
        { error: "Terminal não encontrado, inativo ou token inválido." },
        401
      );
    }
    await setTerminalCookie(terminal);
    return jsonOk({ terminal });
  } catch (err) {
    return handleApiError(err);
  }
}
