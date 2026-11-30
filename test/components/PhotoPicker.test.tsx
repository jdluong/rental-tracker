// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PhotoPicker } from "@/components/PhotoPicker";

// Real compression needs a real browser (canvas); here it's a stand-in that records what it got.
const { compressPhoto } = vi.hoisted(() => ({ compressPhoto: vi.fn() }));
vi.mock("@/lib/compress-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/compress-image")>()),
  compressPhoto,
}));

const compressed = { image: new Blob(["img"], { type: "image/webp" }), thumbnail: new Blob(["t"]), width: 800, height: 600 };
const png = () => new File(["png-bytes"], "house.png", { type: "image/png" });

beforeEach(() => {
  compressPhoto.mockReset().mockResolvedValue(compressed);
});

describe("L5: photo picker", () => {
  it("shows the photo with a description, or a hint when there's none", () => {
    const { rerender } = render(<PhotoPicker title="123 Main St" src={null} onPhoto={vi.fn()} />);
    expect(screen.getByText(/No photo yet/)).toBeInTheDocument();
    expect(screen.getByLabelText("Upload photo")).toHaveAttribute("accept", "image/*");

    rerender(<PhotoPicker title="123 Main St" src="/photos/1?v=1" onPhoto={vi.fn()} onRemove={vi.fn()} />);
    expect(screen.getByRole("img", { name: "Photo of 123 Main St" })).toHaveAttribute("src", "/photos/1?v=1");
    expect(screen.getByLabelText("Replace photo")).toBeInTheDocument();
  });

  it("compresses an uploaded photo and hands it over", async () => {
    const user = userEvent.setup();
    const onPhoto = vi.fn();
    render(<PhotoPicker title="x" src={null} onPhoto={onPhoto} />);
    const file = png();
    await user.upload(screen.getByLabelText("Upload photo"), file);
    expect(compressPhoto).toHaveBeenCalledWith(file);
    await vi.waitFor(() => expect(onPhoto).toHaveBeenCalledWith(compressed));
  });

  it("takes an image pasted anywhere on the page, and ignores pasted text", async () => {
    const onPhoto = vi.fn();
    render(<PhotoPicker title="x" src={null} onPhoto={onPhoto} />);

    fireEvent.paste(document, { clipboardData: { files: [], items: [{ kind: "string", type: "text/plain" }] } });
    expect(compressPhoto).not.toHaveBeenCalled();

    const file = png();
    fireEvent.paste(document, { clipboardData: { files: [file], items: [] } });
    expect(compressPhoto).toHaveBeenCalledWith(file);
    await vi.waitFor(() => expect(onPhoto).toHaveBeenCalledWith(compressed));
  });

  it("explains when an image can't be used", async () => {
    const user = userEvent.setup();
    const { ImageError } = await import("@/lib/compress-image");
    compressPhoto.mockRejectedValueOnce(new ImageError("This image format isn't supported; try a JPEG or PNG"));
    const onPhoto = vi.fn();
    render(<PhotoPicker title="x" src={null} onPhoto={onPhoto} />);
    await user.upload(screen.getByLabelText("Upload photo"), png());
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't supported");
    expect(onPhoto).not.toHaveBeenCalled();
  });

  it("removes the photo on request", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<PhotoPicker title="x" src="/photos/1?v=1" onPhoto={vi.fn()} onRemove={onRemove} />);
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(onRemove).toHaveBeenCalledOnce();
  });
});
