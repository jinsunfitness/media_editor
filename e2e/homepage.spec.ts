/**
 * E2E tests for the home page UI.
 * Requires: npm run dev running on localhost:3000
 */
import { test, expect } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Creates a minimal valid PNG file for upload tests */
function createTestPng(): string {
  // 1x1 red pixel PNG (minimal valid file)
  const pngBuffer = Buffer.from(
    "89504e470d0a1a0a0000000d494844520000000100000001080200000090" +
    "77533800000000c49444154789c6260f8cfc00000000200016e0054e00000" +
    "0000049454e44ae426082",
    "hex"
  );
  const tmpPath = path.join(os.tmpdir(), "test-upload.png");
  fs.writeFileSync(tmpPath, pngBuffer);
  return tmpPath;
}

// ── Page load ─────────────────────────────────────────────────────────────────

test("home page loads with uploader and viral mode toggle", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("Drop media here")).toBeVisible();
  await expect(page.getByPlaceholder("https://example.com/photo.jpg")).toBeVisible();
  await expect(page.getByText("Edit with AI")).toBeVisible();
  await expect(page.getByRole("switch")).toBeVisible();
});

test("Edit with AI button is disabled without input", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Edit with AI" });
  await expect(button).toBeDisabled();
});

// ── Viral Mode toggle ──────────────────────────────────────────────────────────

test("viral mode toggle switches state visually", async ({ page }) => {
  await page.goto("/");

  const toggle = page.getByRole("switch");
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  // Expanded description should appear
  await expect(page.getByText(/optimised for maximum scroll-stop/i)).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText(/optimised for maximum scroll-stop/i)).not.toBeVisible();
});

test("viral mode tooltip appears on hover", async ({ page }) => {
  await page.goto("/");

  // Hover over the info icon div — use the paragraph as an anchor, its parent
  // carries the onMouseEnter handler that shows the tooltip
  await page.getByText("Viral Mode").hover();

  // Tooltip text
  await expect(page.getByText("Optimises for reach & engagement")).toBeVisible({ timeout: 2000 });
});

// ── URL input ─────────────────────────────────────────────────────────────────

test("pasting a URL enables the submit button", async ({ page }) => {
  await page.goto("/");

  const urlInput = page.getByPlaceholder("https://example.com/photo.jpg");
  await urlInput.fill("https://example.com/test.jpg");

  const button = page.getByRole("button", { name: "Edit with AI" });
  await expect(button).toBeEnabled();
});

test("media type toggle appears after URL is entered", async ({ page }) => {
  await page.goto("/");

  await page.getByPlaceholder("https://example.com/photo.jpg").fill("https://example.com/clip.mp4");

  await expect(page.getByRole("button", { name: "image" })).toBeVisible();
  await expect(page.getByRole("button", { name: "video" })).toBeVisible();
});

// ── File upload ────────────────────────────────────────────────────────────────

test("file upload shows preview and enables submit", async ({ page }) => {
  await page.goto("/");

  const testFile = createTestPng();
  const fileInput = page.locator('input[type="file"]');

  await fileInput.setInputFiles(testFile);

  // File name appears
  await expect(page.getByText("test-upload.png")).toBeVisible();

  // Submit becomes enabled
  const button = page.getByRole("button", { name: "Edit with AI" });
  await expect(button).toBeEnabled();

  fs.unlinkSync(testFile);
});

test("removing a file resets the upload area", async ({ page }) => {
  await page.goto("/");

  const testFile = createTestPng();
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles(testFile);

  await page.getByRole("button", { name: "Remove file" }).click();

  await expect(page.getByText("Drop media here")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit with AI" })).toBeDisabled();

  fs.unlinkSync(testFile);
});

// ── Template selector ──────────────────────────────────────────────────────────

test("template grid loads and shows template names", async ({ page }) => {
  await page.goto("/");

  // Templates are fetched from /api/templates
  await expect(page.getByText("Sunset Wanderer")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("Beast Mode")).toBeVisible();
});

test("selecting a template highlights it", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Sunset Wanderer").waitFor({ timeout: 5000 });

  await page.getByText("Sunset Wanderer").first().click();

  // Use the button role to avoid strict-mode violation — after selection, the
  // template name also appears in the detail pill below the grid.
  const card = page.getByRole("button", { name: /Sunset Wanderer/ });
  await expect(card).toHaveClass(/border-indigo-500/);
});

// ── API routes ─────────────────────────────────────────────────────────────────

test("GET /api/templates returns array of templates", async ({ request }) => {
  const response = await request.get("/api/templates");
  expect(response.status()).toBe(200);

  const body = await response.json();
  // Response shape is { templates: Template[] }
  expect(Array.isArray(body.templates)).toBe(true);
  expect(body.templates.length).toBeGreaterThan(0);
  expect(body.templates[0]).toMatchObject({
    id: expect.any(String),
    name: expect.any(String),
    style: expect.any(String),
  });
});

test("GET /api/metrics/viral-mode returns metrics shape", async ({ request }) => {
  const response = await request.get("/api/metrics/viral-mode");
  expect(response.status()).toBe(200);

  const body = await response.json();
  expect(body).toMatchObject({
    total:       expect.any(Number),
    success:     expect.any(Number),
    failed:      expect.any(Number),
    pending:     expect.any(Number),
    successRate: expect.any(Number),
  });
});

test("POST /api/upload rejects request without file", async ({ request }) => {
  const response = await request.post("/api/upload", {
    multipart: {},
  });
  expect(response.status()).toBe(400);
});

test("POST /api/process-media rejects missing mediaUrl", async ({ request }) => {
  const response = await request.post("/api/process-media", {
    data: { mediaType: "image" },
  });
  expect(response.status()).toBe(422);
  const body = await response.json();
  expect(body.error).toBe("Validation failed");
});

test("POST /api/process-media accepts valid payload and returns jobId", async ({ request }) => {
  // First upload a file to get a real URL
  const testFile = createTestPng();
  const fileContent = fs.readFileSync(testFile);

  const uploadRes = await request.post("/api/upload", {
    multipart: {
      file: {
        name: "test.png",
        mimeType: "image/png",
        buffer: fileContent,
      },
    },
  });
  expect(uploadRes.status()).toBe(200);
  const { url } = await uploadRes.json() as { url: string };

  const processRes = await request.post("/api/process-media", {
    data: { mediaUrl: url, mediaType: "image" },
  });
  expect(processRes.status()).toBe(202);
  const body = await processRes.json() as { jobId: string; status: string };
  expect(body.jobId).toBeDefined();
  expect(body.status).toBe("pending");

  fs.unlinkSync(testFile);
});
