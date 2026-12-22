import { describe, expect, it } from "vitest";
import { createMemoryFilePicker } from "../memory";

describe("FilePicker memory adapter", () => {
  it("returns queued fixture bytes with defensive copies, records options, handles cancellation, and propagates read errors", async () => {
    const originalBytes = new Uint8Array([0x3c, 0x4f, 0x46, 0x58, 0x3e]);
    const picker = createMemoryFilePicker([
      { name: "extrato-itau.ofx", bytes: originalBytes },
      null,
      new Error("Falha ao ler arquivo do disco."),
    ]);

    const first = await picker.pickFile({
      title: "Selecionar extrato OFX",
      filters: [{ name: "Extratos OFX", extensions: ["ofx"] }],
    });
    expect(first).not.toBeNull();
    expect(first?.name).toBe("extrato-itau.ofx");
    expect(Array.from(first!.bytes)).toEqual([0x3c, 0x4f, 0x46, 0x58, 0x3e]);

    // Mutating returned bytes does not mutate the caller's fixture bytes
    first!.bytes[0] = 0x00;
    expect(originalBytes[0]).toBe(0x3c);

    // Next queued null simulates cancelling the native file dialog
    const cancelled = await picker.pickFile();
    expect(cancelled).toBeNull();

    // Next queued Error simulates a filesystem read failure
    await expect(picker.pickFile()).rejects.toThrow(
      "Falha ao ler arquivo do disco.",
    );

    // Exhausted queue returns null cleanly
    expect(await picker.pickFile()).toBeNull();

    // Subsequent enqueue adds another fixture
    picker.enqueue({
      name: "extrato-nubank.ofx",
      bytes: new Uint8Array([0x41, 0x42]),
    });
    const next = await picker.pickFile();
    expect(next?.name).toBe("extrato-nubank.ofx");
    expect(Array.from(next!.bytes)).toEqual([0x41, 0x42]);

    expect(picker.calls).toHaveLength(5);
    expect(picker.calls[0]).toEqual({
      title: "Selecionar extrato OFX",
      filters: [{ name: "Extratos OFX", extensions: ["ofx"] }],
    });
  });
});
