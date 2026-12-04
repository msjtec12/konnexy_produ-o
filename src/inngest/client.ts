import { EventSchemas, Inngest } from "inngest";
import type { KonnexyEvents } from "./events";

export const inngest = new Inngest({
  id: "konnexy-producao",
  schemas: new EventSchemas().fromRecord<KonnexyEvents>(),
});
