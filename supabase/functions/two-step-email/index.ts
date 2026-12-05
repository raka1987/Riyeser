// The "two-step-email" Edge Function. All of it is in handler.ts (tested by two_step_email_test.ts); this only serves it.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
