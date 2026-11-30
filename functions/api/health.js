function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function onRequestGet({ env }) {
  return jsonResponse({
    configured: Boolean(env.GEMINI_API_KEY?.trim()),
    model: "gemini-3.8-flash"
  });
}
