// The "assist" Edge Function: Riyeser's AI writing help. All of it is in handler.ts (tested by assist_test.ts).
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
