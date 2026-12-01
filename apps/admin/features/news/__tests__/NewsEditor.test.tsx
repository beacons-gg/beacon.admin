import { MAX_NEWS_BODY, MAX_NEWS_SUMMARY, MAX_NEWS_TITLE } from "@beaconsgg/protocol-types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { WALLET } from "@/features/servers/__tests__/fixtures";
import { newsPostFixture } from "./fixtures";

/*
 * The editor as an operator meets it: the bounds, the live preview, the warnings under the body and
 * the image controls. The signed calls and the photo upload are stubbed; the parser and the
 * renderer run for real, so the preview is the one the feed shows.
 */

const api = vi.hoisted(() => ({ post: vi.fn(), update: vi.fn() }));
const upload = vi.hoisted(() => vi.fn());

vi.mock("../api", () => ({ newsPost: api.post, newsUpdate: api.update }));
vi.mock("@/features/places", () => ({ uploadFullPhoto: upload }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const { NewsEditor, NO_MEDIA } = await import("../NewsEditor");
const { END_INCOMPLETE, END_PASSED } = await import("../logic");

const ORIGIN = "https://alpha.example";
const HASH = "B".repeat(43);
const onSaved = vi.fn(() => Promise.resolve());

function renderEditor(over: Partial<Parameters<typeof NewsEditor>[0]> = {}) {
  return render(
    <NewsEditor
      origin={ORIGIN}
      wallet={WALLET as never}
      hasMedia
      admitted={[]}
      onSaved={onSaved}
      onCancel={vi.fn()}
      {...over}
    />,
  );
}

const body = () => screen.getByLabelText("Body") as HTMLTextAreaElement;
const preview = () => screen.getByTestId("news-preview");
const setBody = (value: string) => fireEvent.change(body(), { target: { value } });

/** Fill the two required fields, so a submit that reaches the editor's form would publish. */
async function fillRequired(): Promise<void> {
  await userEvent.type(screen.getByLabelText("Title"), "Event");
  await userEvent.type(screen.getByLabelText("Summary"), "Soon.");
}

/** Upload a picked image and wait for the alt text dialog. */
async function uploadImage(): Promise<HTMLElement> {
  upload.mockResolvedValue(HASH);
  const file = new File(["png"], "fox.png", { type: "image/png" });
  await userEvent.upload(screen.getByLabelText("Image file"), file);
  return screen.findByLabelText("Alt text");
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => vi.restoreAllMocks());

describe("NewsEditor", () => {
  it("holds each field to the server's bound", () => {
    renderEditor();
    expect(screen.getByLabelText("Title").getAttribute("maxlength")).toBe(String(MAX_NEWS_TITLE));
    expect(screen.getByLabelText("Summary").getAttribute("maxlength")).toBe(
      String(MAX_NEWS_SUMMARY),
    );
    expect(body().getAttribute("maxlength")).toBe(String(MAX_NEWS_BODY));
  });

  it("says what is missing and sends nothing", async () => {
    renderEditor();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByText("Write a title. Write a summary.")).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("publishes the post and hands control back", async () => {
    api.post.mockResolvedValue(newsPostFixture());
    renderEditor({ admitted: ["scout", "acme"] });
    await fillRequired();
    // An admitted game is a shortcut into the games field.
    await userEvent.click(screen.getByRole("button", { name: "scout" }));
    setBody("## Saturday");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        ORIGIN,
        WALLET,
        {
          title: "Event",
          summary: "Soon.",
          kind: "news",
          pinned: false,
          body: "## Saturday",
          games: ["scout"],
        },
        expect.any(String),
      ),
    );
    expect(onSaved).toHaveBeenCalled();
  });

  it("updates a post by its id", async () => {
    const post = newsPostFixture();
    api.update.mockResolvedValue(post);
    renderEditor({ post });
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(post.title);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith(
        ORIGIN,
        WALLET,
        expect.objectContaining({ id: post.id, title: post.title, kind: "event" }),
      ),
    );
  });

  it("shows a refusal and keeps every field as it was", async () => {
    api.post.mockRejectedValue(new ApiError(400, "the media store holds no image abc", "invalid"));
    renderEditor();
    await fillRequired();
    setBody("Text");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/the media store holds no image abc/)).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Event");
    expect(body().value).toBe("Text");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("previews the body as the feed renders it, with raw HTML as text", () => {
    renderEditor();
    setBody("## Hello\n\n<script>alert(1)</script> **bold**");
    expect(preview().querySelector("h2")?.textContent).toBe("Hello");
    expect(preview().querySelector("strong")?.textContent).toBe("bold");
    expect(preview().querySelector("script")).toBeNull();
    expect(preview().textContent).toContain("<script>alert(1)</script>");
  });

  it("warns under the editor about what the subset drops", () => {
    renderEditor();
    setBody("See [this](http://example.com).");
    expect(screen.getByRole("list", { name: "Warnings" }).textContent).toContain(
      "Line 1: a link must start with https:// or mailto:",
    );
  });

  it("uploads an image, asks for its alt text and inserts its line at the cursor", async () => {
    upload.mockResolvedValue(HASH);
    renderEditor();
    setBody("Before\nAfter");
    body().setSelectionRange(6, 6);
    fireEvent.select(body());

    const file = new File(["png"], "fox.png", { type: "image/png" });
    await userEvent.upload(screen.getByLabelText("Image file"), file);
    expect(upload).toHaveBeenCalledWith(ORIGIN, WALLET, file);

    await userEvent.type(await screen.findByLabelText("Alt text"), "A fox");
    await userEvent.click(screen.getByRole("button", { name: "Insert image" }));
    expect(body().value).toBe(`Before\n![A fox](media:${HASH})\nAfter`);
    const img = preview().querySelector("img");
    expect(img?.getAttribute("src")).toBe(`${ORIGIN}/media/${HASH}`);
    expect(img?.getAttribute("alt")).toBe("A fox");
  });

  it("inserts an image without publishing the post, by button or by Enter", async () => {
    renderEditor();
    await fillRequired();
    await userEvent.type(await uploadImage(), "A fox{Enter}");
    expect(body().value).toBe(`![A fox](media:${HASH})`);
    await userEvent.type(await uploadImage(), "A cat");
    await userEvent.click(screen.getByRole("button", { name: "Insert image" }));
    expect(body().value).toBe(`![A fox](media:${HASH})\n![A cat](media:${HASH})`);
    expect(api.post).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("refuses an alt text that is empty once cleaned", async () => {
    renderEditor();
    const alt = await uploadImage();
    fireEvent.change(alt, { target: { value: "]]" } });
    expect(
      (screen.getByRole("button", { name: "Insert image" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.submit(alt);
    expect(body().value).toBe("");
    expect(screen.getByLabelText("Alt text")).toBeTruthy();
  });

  it("opens a preview link in a new tab and leaves the console where it is", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderEditor();
    setBody("See [the site](https://example.com/news).");
    const link = preview().querySelector("a");
    expect(link).toBeTruthy();
    // `fireEvent` answers false when a handler prevented the default: the tab doesn't navigate.
    expect(fireEvent.click(link!)).toBe(false);
    expect(open).toHaveBeenCalledWith("https://example.com/news", "_blank", "noopener,noreferrer");
  });

  it("retries a failed publish under the same nonce, and a new draft under a new one", async () => {
    api.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.post.mockImplementation((_origin, _wallet, params: object) =>
      Promise.resolve({ ...newsPostFixture(), ...params }),
    );
    const { unmount } = renderEditor();
    await fillRequired();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Failed to fetch")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [first, second] = api.post.mock.calls.map((call) => call[3] as string);
    expect(first).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(second).toBe(first);
    // The retry answered the draft as it stands, so nothing follows it.
    expect(api.update).not.toHaveBeenCalled();

    unmount();
    renderEditor();
    await fillRequired();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
    expect(api.post.mock.calls[2]?.[3]).not.toBe(first);
  });

  it("keeps the nonce when the follow-up update fails, so the next try finds the same post", async () => {
    const stored = newsPostFixture({
      title: "Event",
      summary: "Soon.",
      kind: "news",
      body: "First",
    });
    api.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.post.mockResolvedValue(stored);
    api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.update.mockResolvedValue({ ...stored, body: "Second" });
    renderEditor();
    await fillRequired();
    setBody("First");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Failed to fetch")).toBeTruthy();
    setBody("Second");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const nonces = api.post.mock.calls.map((call) => call[3]);
    expect(nonces).toHaveLength(3);
    expect(new Set(nonces).size).toBe(1);
    expect(api.update).toHaveBeenCalledTimes(2);
  });

  it("follows a retried publish with an update when the draft changed after a lost reply", async () => {
    // The first reply is lost after the server stored the post, so the retry answers that post.
    const stored = newsPostFixture({
      title: "Event",
      summary: "Soon.",
      kind: "news",
      body: "First",
    });
    api.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.post.mockResolvedValue(stored);
    api.update.mockResolvedValue({ ...stored, body: "Second" });
    renderEditor();
    await fillRequired();
    setBody("First");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Failed to fetch")).toBeTruthy();
    setBody("Second");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.update).toHaveBeenCalledWith(
      ORIGIN,
      WALLET,
      expect.objectContaining({ id: stored.id, body: "Second" }),
    );
    expect(api.post.mock.invocationCallOrder[1]).toBeLessThan(
      api.update.mock.invocationCallOrder[0]!,
    );
  });

  it("warns about an end time that has passed and refuses to publish with it", async () => {
    renderEditor();
    await fillRequired();
    fireEvent.change(screen.getByLabelText("Leaves the feed at"), {
      target: { value: "2020-01-01T10:00" },
    });
    expect(screen.getByRole("list", { name: "Warnings" }).textContent).toContain(END_PASSED);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByText(END_PASSED, { selector: "p" })).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("refuses an end time typed only in part rather than clearing it", async () => {
    const post = newsPostFixture({ until: "2099-01-01T00:00:00.000Z" });
    renderEditor({ post });
    const until = screen.getByLabelText("Leaves the feed at") as HTMLInputElement;
    // A browser reports a half-typed date as "" with `badInput` set; jsdom has no such state.
    Object.defineProperty(until, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.change(until, { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText(END_INCOMPLETE, { selector: "p" })).toBeTruthy();
    expect(api.update).not.toHaveBeenCalled();
  });

  it("shows an upload's refusal beside the image controls", async () => {
    upload.mockRejectedValue(new ApiError(413, "too large"));
    renderEditor();
    await userEvent.upload(
      screen.getByLabelText("Image file"),
      new File(["x"], "big.png", { type: "image/png" }),
    );
    expect(await screen.findByText(/too large/)).toBeTruthy();
    expect(screen.queryByLabelText("Alt text")).toBeNull();
  });

  it("hides the image controls without media and says why", () => {
    renderEditor({ hasMedia: false });
    expect(screen.queryByRole("button", { name: "Add image" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose from media" })).toBeNull();
    expect(screen.getByText(NO_MEDIA)).toBeTruthy();
    // The preview shows the alt text in place of an image the server can't serve.
    setBody(`![A fox](media:${HASH})`);
    expect(preview().querySelector("img")).toBeNull();
    expect(preview().textContent).toContain("A fox");
  });
});
