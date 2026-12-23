export interface PickedFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface PickFileFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

export interface PickFileOptions {
  readonly title?: string;
  readonly filters?: readonly PickFileFilter[];
}

export interface FilePicker {
  pickFile(options?: PickFileOptions): Promise<PickedFile | null>;
}
