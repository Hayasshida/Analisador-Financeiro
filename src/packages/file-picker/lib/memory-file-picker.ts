import type { FilePicker, PickedFile, PickFileOptions } from "./file-picker";

export type MemoryFilePickerResult = PickedFile | null | Error;

export interface MemoryFilePicker extends FilePicker {
  readonly calls: readonly PickFileOptions[];
  enqueue(result: MemoryFilePickerResult): void;
}

function clonePickedFile(file: PickedFile): PickedFile {
  return {
    name: file.name,
    bytes: new Uint8Array(file.bytes),
  };
}

export function createMemoryFilePicker(
  initialResults: readonly MemoryFilePickerResult[] = [],
): MemoryFilePicker {
  const queue: MemoryFilePickerResult[] = initialResults.map((item) =>
    item instanceof Error || item === null ? item : clonePickedFile(item),
  );
  const calls: PickFileOptions[] = [];

  return {
    calls,

    enqueue(result: MemoryFilePickerResult): void {
      queue.push(
        result instanceof Error || result === null
          ? result
          : clonePickedFile(result),
      );
    },

    async pickFile(options?: PickFileOptions): Promise<PickedFile | null> {
      calls.push(options ?? {});
      const next = queue.shift();
      if (next === undefined || next === null) {
        return null;
      }
      if (next instanceof Error) {
        throw next;
      }
      return clonePickedFile(next);
    },
  };
}
