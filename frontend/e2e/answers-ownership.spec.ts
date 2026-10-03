import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, freshSharedToken, registerPatient } from "./platform-session";

/**
 * Saved answers belong to the person who asked. Nobody else can list or
 * delete them, and nothing is listed without a session.
 *
 * The manual q2 flow is used to create a saved answer because it works offline
 * and stores a row the same way chat does.
 */

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function createSavedAnswer(request: APIRequestContext, token: string): Promise<void> {
  const res = await request.post(`${API}/api/manual/q2`, { headers: bearer(token), data: { diseaseSlug: "diabetes" } });
  expect(res.status(), "manual q2 answers").toBe(200);
}

async function listIds(request: APIRequestContext, token: string): Promise<string[]> {
  const res = await request.get(`${API}/api/answers?limit=100`, { headers: bearer(token) });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { answers: Array<{ id: string }> };
  return body.answers.map((row) => row.id);
}

test.describe("saved answers belong to their owner", () => {
  let owner: string;
  let other: string;

  test.beforeAll(async () => {
    owner = (await freshSharedToken()) ?? "";
    // Sign-ups are rate limited, so the second account is created only here.
    other = (owner && (await registerPatient("PW Other Patient"))) || "";
  });

  test.beforeEach(() => {
    test.skip(!owner || !other, "Backend API not available for two test patients");
  });

  test("listing and deleting need a session", async ({ request }) => {
    expect((await request.get(`${API}/api/answers`)).status()).toBe(401);
    expect((await request.delete(`${API}/api/answers/anything`)).status()).toBe(401);
  });

  test("a saved answer is listed only to the person who asked", async ({ request }) => {
    const before = await listIds(request, owner);
    await createSavedAnswer(request, owner);
    await expect.poll(async () => (await listIds(request, owner)).length, { timeout: 15_000 }).toBeGreaterThan(before.length);

    const mine = (await listIds(request, owner)).filter((id) => !before.includes(id));
    expect(mine.length).toBeGreaterThan(0);
    const theirs = await listIds(request, other);
    for (const id of mine) expect(theirs, "another user's list").not.toContain(id);
  });

  test("only the owner can delete, and a stranger gets the same answer as for a missing row", async ({ request }) => {
    await createSavedAnswer(request, owner);
    let id = "";
    await expect
      .poll(async () => {
        const ids = await listIds(request, owner);
        id = ids[0] ?? "";
        return ids.length;
      }, { timeout: 15_000 })
      .toBeGreaterThan(0);

    const asStranger = await request.delete(`${API}/api/answers/${id}`, { headers: bearer(other) });
    expect(asStranger.status()).toBe(404);
    expect(await listIds(request, owner), "row survived the stranger's attempt").toContain(id);

    const asOwner = await request.delete(`${API}/api/answers/${id}`, { headers: bearer(owner) });
    expect(asOwner.status()).toBe(200);
    expect(await listIds(request, owner)).not.toContain(id);

    const again = await request.delete(`${API}/api/answers/${id}`, { headers: bearer(owner) });
    expect(again.status(), "deleting twice is a 404, not an error").toBe(404);
  });
});
