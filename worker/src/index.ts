export interface Env {
  DATA: R2Bucket;
  SITE_URL: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") {
      const meta = await env.DATA.head("meta.json");
      return Response.json({ ok: true, r2: true, meta: meta ? meta.uploaded : null });
    }
    return new Response(
      `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>준비 중</title>
<body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0;color:#234">
<p>realestate.ssyworks.com · 준비 중</p></body>`,
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
  },
};
