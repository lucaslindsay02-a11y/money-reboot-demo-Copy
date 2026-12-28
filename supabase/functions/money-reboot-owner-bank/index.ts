// Member requests verify Auth and a live database session. The only other
// operation accepts an expiring, single-use scheduler ticket with no user input.
import { ownerBank } from './runtime.mjs';
let serve: (request: Request) => Response | Promise<Response> = () => new Response(null, { status: 503 });
try {
  serve = ownerBank({ read: (name: string) => Deno.env.get(name) });
} catch {
  /* disabled on incomplete configuration */
}
Deno.serve(serve);
