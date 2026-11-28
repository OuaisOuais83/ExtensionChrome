// RED-phase stub: the Worker boots but answers nothing useful yet.
export default {
  async fetch(
    _request: Request,
    _env: Env,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    return new Response("", { status: 500 });
  },
} satisfies ExportedHandler<Env>;
