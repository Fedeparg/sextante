import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCsvDownload } from "./use-csv-download";

const downloadBlob = vi.fn<(blob: Blob, fileName: string) => void>();
vi.mock("@/shared/format/download", () => ({ downloadBlob: (blob: Blob, name: string) => downloadBlob(blob, name) }));

/** Bytes of a Blob (FileReader: available in jsdom whatever its Blob API level). */
function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(blob);
  });
}

describe("useCsvDownload", () => {
  beforeEach(() => {
    downloadBlob.mockReset();
  });

  it("the downloaded file starts with the UTF-8 BOM bytes, so Excel keeps accents and the €", async () => {
    const { result } = renderHook(() => useCsvDownload());

    let ok = false;
    act(() => {
      ok = result.current.download(() => "Año;Importe\r\nAcción;12,5 €\r\n", "ventas.csv");
    });

    expect(ok).toBe(true);
    const [blob, fileName] = downloadBlob.mock.calls[0] ?? [];
    expect(fileName).toBe("ventas.csv");
    expect(blob?.type).toBe("text/csv;charset=utf-8");
    const bytes = await bytesOf(blob ?? new Blob());
    // EF BB BF is the UTF-8 byte order mark (U+FEFF); the content follows untouched.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("Año;Importe\r\nAcción;12,5 €\r\n");
  });

  it("reports a failed download instead of throwing", () => {
    downloadBlob.mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useCsvDownload());

    let ok = true;
    act(() => {
      ok = result.current.download(() => "a\r\n", "x.csv");
    });

    expect(ok).toBe(false);
    expect(result.current.failed).toBe(true);
  });
});
