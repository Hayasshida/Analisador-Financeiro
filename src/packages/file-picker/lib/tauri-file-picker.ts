import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import type { FilePicker, PickedFile, PickFileOptions } from "./file-picker";

function extractFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  const baseName = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  return baseName || filePath;
}

function toError(cause: unknown, fallbackMessage: string): Error {
  if (cause instanceof Error) {
    return cause;
  }
  if (typeof cause === "string" && cause.trim()) {
    return new Error(cause);
  }
  return new Error(fallbackMessage);
}

export function createTauriFilePicker(): FilePicker {
  return {
    async pickFile(options?: PickFileOptions): Promise<PickedFile | null> {
      try {
        const selected = await open({
          multiple: false,
          directory: false,
          title: options?.title,
          filters: options?.filters?.map((filter) => ({
            name: filter.name,
            extensions: [...filter.extensions],
          })),
        });

        if (typeof selected !== "string" || selected.length === 0) {
          return null;
        }

        const bytes = await readFile(selected);
        return {
          name: extractFileName(selected),
          bytes,
        };
      } catch (error) {
        throw toError(error, "Não foi possível ler o arquivo selecionado.");
      }
    },
  };
}
