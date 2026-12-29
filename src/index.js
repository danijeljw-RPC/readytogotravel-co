import pg from "pg";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/subscribe") {
      if (request.method !== "POST") {
        return json({ message: "Method not allowed." }, 405);
      }

      let input;
      try {
        input = await request.json();
      } catch {
        return json({ message: "Invalid request." }, 400);
      }

      // Honeypot. Real users never see or fill this field.
      if (String(input.company ?? "").trim()) {
        return json({ message: "You’re on the list." });
      }

      const email = String(input.email ?? "").trim().toLowerCase();
      const site = String(input.site ?? "").trim().toLowerCase();

      if (!email || email.length > 254 || !emailPattern.test(email)) {
        return json({ message: "Enter a valid email address." }, 400);
      }

      if (site !== "corporate") {
        return json({ message: "Invalid site." }, 400);
      }

      const client = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
      try {
        await client.connect();
        await client.query(
          `insert into corporate.launch_signups (email) values ($1)
           on conflict (email) do update set updated_at = now()`,
          [email],
        );

        return json({ message: "You’re on the list. We’ll let you know when we launch." });
      } catch (error) {
        console.error("Signup insert failed", error);
        return json({ message: "Could not save your email right now. Please try again." }, 500);
      } finally {
        ctx.waitUntil(client.end().catch(() => {}));
      }
    }

    return env.ASSETS.fetch(request);
  },
};
