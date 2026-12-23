export interface User {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  readonly expectedMonthlyIncomeCents: number | null;
  readonly financialMonthStartDay: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Category {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface Person {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface CreatePersonInput {
  readonly name: string;
}

export interface UpdatePersonInput {
  readonly name: string;
}

export interface CreateCategoryInput {
  readonly name: string;
}

export interface UpdateCategoryInput {
  readonly name: string;
}

export interface DeletionImpact {
  readonly entriesCount: number;
  readonly goalsCount: number;
}

export interface RegisterUserInput {
  readonly name: string;
  readonly username: string;
  readonly password: string;
}

export interface LoginInput {
  readonly username: string;
  readonly password: string;
}

export interface UpdateUserProfileInput {
  readonly name: string;
  readonly expectedMonthlyIncomeCents: number | null;
  readonly financialMonthStartDay: number;
}

export interface ChangePasswordInput {
  readonly currentPassword: string;
  readonly newPassword: string;
}

export interface FinancialMonthWindow {
  readonly referenceMonth: string;
  readonly startDay: number;
  readonly startDate: string;
  readonly endDate: string;
}

export const BANK_ACCOUNT_TYPES = [
  "checking",
  "savings",
  "credit_card",
  "wallet",
] as const;

export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export type BankAccountListStatus = "active" | "archived" | "all";

export interface BankAccount {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly institution: string | null;
  readonly accountType: BankAccountType;
  readonly initialBalanceCents: number;
  readonly currentBalanceCents: number;
  readonly archivedAt: string | null;
  readonly createdAt: string;
}

export interface ListBankAccountsOptions {
  readonly status?: BankAccountListStatus;
}

export interface CreateBankAccountInput {
  readonly name: string;
  readonly institution?: string | null;
  readonly accountType: BankAccountType;
  readonly initialBalanceCents?: number;
}

export interface UpdateBankAccountInput {
  readonly name: string;
  readonly institution?: string | null;
  readonly accountType: BankAccountType;
  readonly initialBalanceCents: number;
}

export type EntrySource = "manual" | "ofx";

export type EntryClassificationFilter =
  | "all"
  | "pending"
  | "missing_person"
  | "missing_category";

export interface Entry {
  readonly id: string;
  readonly userId: string;
  readonly bankAccountId: string;
  readonly personId: string | null;
  readonly categoryId: string | null;
  readonly amountCents: number;
  readonly occurredOn: string;
  readonly description: string;
  readonly source: EntrySource;
  readonly importKey: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateEntryInput {
  readonly bankAccountId: string;
  readonly amountCents: number;
  readonly occurredOn: string;
  readonly description: string;
  readonly personId?: string | null;
  readonly categoryId?: string | null;
}

export interface UpdateEntryInput {
  readonly bankAccountId: string;
  readonly amountCents: number;
  readonly occurredOn: string;
  readonly description: string;
  readonly personId?: string | null;
  readonly categoryId?: string | null;
}

export interface ClassifyEntryInput {
  readonly personId?: string | null;
  readonly categoryId?: string | null;
}

export interface ListEntriesFilter {
  readonly referenceMonth?: string;
  readonly bankAccountId?: string;
  readonly personId?: string | null;
  readonly categoryId?: string | null;
  readonly search?: string;
  readonly classification?: EntryClassificationFilter;
}

export type OfxVersion = "1.x" | "2.x";

export type OfxDetectedEncoding =
  | "utf-8"
  | "utf-16le"
  | "utf-16be"
  | "windows-1252";

export type OfxDuplicateReason = "already_imported" | "duplicate_in_file";

export interface PreviewOfxImportInput {
  readonly bankAccountId: string;
  readonly bytes: Uint8Array;
}

export interface OfxPreviewItem {
  readonly importKey: string;
  readonly fitId: string | null;
  readonly occurredOn: string;
  readonly amountCents: number;
  readonly description: string;
}

export interface OfxPreviewDuplicateItem extends OfxPreviewItem {
  readonly duplicateReason: OfxDuplicateReason;
}

export interface OfxImportPreview {
  readonly bankAccountId: string;
  readonly ofxVersion: OfxVersion;
  readonly detectedEncoding: OfxDetectedEncoding;
  readonly totalItems: number;
  readonly newItems: readonly OfxPreviewItem[];
  readonly duplicateItems: readonly OfxPreviewDuplicateItem[];
}

export interface ConfirmOfxImportInput {
  readonly bankAccountId: string;
  readonly bytes: Uint8Array;
  readonly classifications?: Readonly<Record<string, ClassifyEntryInput>>;
}

export interface OfxImportResult {
  readonly bankAccountId: string;
  readonly importedEntries: readonly Entry[];
  readonly skippedDuplicatesCount: number;
}

export interface App {
  readonly auth: {
    register(input: RegisterUserInput): Promise<User>;
    login(input: LoginInput): Promise<User>;
    logout(): void;
    getCurrentUser(): User | null;
  };
  readonly user: {
    get(): Promise<User>;
    updateProfile(input: UpdateUserProfileInput): Promise<User>;
    changePassword(input: ChangePasswordInput): Promise<void>;
  };
  readonly people: {
    list(): Promise<Person[]>;
    create(input: CreatePersonInput): Promise<Person>;
    update(id: string, input: UpdatePersonInput): Promise<Person>;
    getDeleteImpact(id: string): Promise<DeletionImpact>;
    delete(id: string): Promise<void>;
  };
  readonly categories: {
    list(): Promise<Category[]>;
    create(input: CreateCategoryInput): Promise<Category>;
    update(id: string, input: UpdateCategoryInput): Promise<Category>;
    getDeleteImpact(id: string): Promise<DeletionImpact>;
    delete(id: string): Promise<void>;
  };
  readonly bankAccounts: {
    list(options?: ListBankAccountsOptions): Promise<BankAccount[]>;
    create(input: CreateBankAccountInput): Promise<BankAccount>;
    update(id: string, input: UpdateBankAccountInput): Promise<BankAccount>;
    archive(id: string): Promise<BankAccount>;
    reactivate(id: string): Promise<BankAccount>;
    delete(id: string): Promise<void>;
  };
  readonly entries: {
    list(filter?: ListEntriesFilter): Promise<Entry[]>;
    create(input: CreateEntryInput): Promise<Entry>;
    update(id: string, input: UpdateEntryInput): Promise<Entry>;
    classify(id: string, input: ClassifyEntryInput): Promise<Entry>;
    delete(id: string): Promise<void>;
  };
  readonly ofxImport: {
    preview(input: PreviewOfxImportInput): Promise<OfxImportPreview>;
    confirm(input: ConfirmOfxImportInput): Promise<OfxImportResult>;
  };
}
