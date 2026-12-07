import { test, expect } from "@playwright/test";

test("custom library starts empty and opens exam analysis tab", async ({ page }) => {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-url-for-build.supabase.co").hostname;
  const user = {
    id: "10000000-0000-4000-8000-000000000001",
    email: "test@example.com",
    aud: "authenticated",
    role: "authenticated",
    user_metadata: {},
    app_metadata: {},
  };
  const token = [
    "eyJhbGciOiJIUzI1NiJ9",
    Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 86400, role: "authenticated" })).toString("base64url"),
    "signature",
  ].join(".");
  await page.addInitScript(
    ({ host, user, token }) =>
      localStorage.setItem(
        `sb-${host.split(".")[0]}-auth-token`,
        JSON.stringify({ access_token: token, refresh_token: "test", expires_at: Math.floor(Date.now() / 1000) + 86400, user })
      ),
    { host, user, token }
  );
  await page.route(`https://${host}/**`, route =>
    route.fulfill({
      json: route.request().url().includes("cosmath_get_my_workspace") ? { id: "academy", name: "Test", role: "owner" } : user,
    })
  );

  await page.goto("/question-bank");
  await expect(page.getByText("비어 있는 커스텀 라이브러리입니다")).toBeVisible();
  await page.getByRole("button", { name: /시험지 분석/ }).first().click();
  await expect(page.getByText("학교 시험지 OCR 정밀 분석")).toBeVisible();
});
