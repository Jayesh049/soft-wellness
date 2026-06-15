const base = process.env.API_BASE ?? "http://127.0.0.1:3333";

const res = await fetch(`${base}/api/platform/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "nobody@example.com", password: "wrongpassword" })
});
const body = await res.json();
console.log("status", res.status, body);
if (res.status === 401 && body.error === "Invalid credentials") {
  console.log("OK — DB reachable (got expected invalid-credentials response)");
} else if (res.status === 500 && body.error?.includes("unreachable")) {
  console.error("FAIL — database still unreachable");
  process.exit(1);
} else {
  console.log("Response OK for connectivity test");
}
